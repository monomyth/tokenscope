// Fallback for browsers without WebGPU. A single dedicated worker keeps the
// verified GGUF in one WASM heap. WebAssembly runs the large projections.
async function makeCPU(file, progress) {
  const wasm = await fetch('matmul.wasm');
  if (!wasm.ok) throw Error('Cannot load the CPU kernels.');
  const { instance } = await WebAssembly.instantiate(await wasm.arrayBuffer());
  const { initialize, project, memory, __heap_base } = instance.exports;
  const base = Math.ceil(__heap_base.value / 32) * 32,
    inputPtr = base + FILE_BYTES,
    outPtr = inputPtr + BATCH * FF * 4;
  const required = outPtr + BATCH * FF * 4;
  try {
    memory.grow(Math.ceil((required - memory.buffer.byteLength) / 65536));
  } catch {
    throw Error('The CPU needs about 3 GB of free memory. Close other tabs or try a desktop browser.');
  }
  initialize();
  const buffer = new Uint8Array(memory.buffer, base, FILE_BYTES);
  await loadCheckpoint(file, (at, data) => buffer.set(data, at), progress);
  const { meta, tensors } = parseGGUF(buffer),
    tokenizerState = tokenizer(meta);
  const embed = buffer.subarray(tensors['token_embd.weight'].start);
  const input = new Float32Array(memory.buffer, inputPtr, BATCH * FF);
  function gain(t) {
    return new Float32Array(memory.buffer, base + t.start, WIDTH);
  }
  function mm(t, x, n) {
    const [width, rows] = t.shape;
    if (n * width !== x.length || n * rows > BATCH * FF || ![12, 14].includes(t.type) || width > FF)
      throw Error('Incorrect projection dimensions');
    input.set(x);
    project(base + t.start, t.type, inputPtr, outPtr, width, rows, n);
    return new Float32Array(memory.buffer, outPtr, n * rows).slice();
  }
  const finalGain = gain(tensors['output_norm.weight']);
  const block = Array.from({ length: LAYERS }, (_, i) => {
    const get = (key) => tensors['blk.' + i + '.' + key + '.weight'];
    return {
      k: get('attn_k'),
      v: get('attn_v'),
      q: get('attn_q'),
      o: get('attn_output'),
      ff: gain(get('ffn_norm')),
      att: gain(get('attn_norm')),
      up: get('ffn_up'),
      gate: get('ffn_gate'),
      down: get('ffn_down'),
      hm: new Float32Array(HEADS),
      fm: new Float32Array(FF),
      keys: new Float32Array(WINDOW * KV),
      values: new Float32Array(WINDOW * KV),
    };
  });
  function masks(edits) {
    block.forEach((b, i) => {
      b.hm.fill(1);
      b.fm.fill(1);
      for (const e of edits)
        if (e.layer === i) {
          if (e.kind === 'layer') {
            b.hm.fill(0);
            b.fm.fill(0);
          }
          if (e.kind === 'head') b.hm[e.index] = 0;
          if (e.kind === 'neuron') b.fm[e.index] = 0;
        }
    });
  }
  function norm(x, gain) {
    const result = new Float32Array(x.length);
    for (let i = 0; i < x.length; i += WIDTH) {
      let sum = 0;
      for (let j = 0; j < WIDTH; j++) sum += x[i + j] * x[i + j];
      const f = 1 / Math.sqrt(sum / WIDTH + 0.00001);
      for (let j = 0; j < WIDTH; j++) result[i + j] = x[i + j] * f * gain[j];
    }
    return result;
  }
  function rotate(x, start, width) {
    for (let j = 0; j < width; j += 64) {
      for (let i = 0; i < 64; i += 2) {
        const t = start * Math.pow(1e7, -i / 64),
          s = Math.sin(t),
          c = Math.cos(t);
        const k = j + i,
          a = x[k],
          b = x[k + 1];
        x[k] = a * c - b * s;
        x[k + 1] = a * s + b * c;
      }
    }
  }
  function attend(b, n, pos, q, k, v, weights) {
    const out = new Float32Array(n * WIDTH),
      scores = new Float32Array(pos + n);
    for (let i = 0; i < n; i++) {
      const p = pos + i;
      rotate(q.subarray(i * WIDTH), p, WIDTH);
      rotate(k.subarray(i * KV), p, KV);
      b.keys.set(k.subarray(i * KV, (i + 1) * KV), p * KV);
      b.values.set(v.subarray(i * KV, (i + 1) * KV), p * KV);
      for (let h = 0; h < HEADS; h++) {
        const a = i * WIDTH + h * 64,
          group = Math.floor(h / 5) * 64;
        let peak = -Infinity,
          sum = 0;
        for (let j = 0; j <= p; j++) {
          let dot = 0;
          for (let t = 0; t < 64; t++) dot += q[a + t] * b.keys[j * KV + group + t];
          scores[j] = dot / 64;
          peak = Math.max(peak, scores[j]);
        }
        for (let j = 0; j <= p; j++) {
          scores[j] = Math.exp(scores[j] - peak);
          sum += scores[j];
        }
        for (let j = 0; j <= p; j++) {
          const prob = scores[j] / sum;
          if (weights) weights[h * (p + 1) + j] = prob;
          const coef = prob * b.hm[h];
          for (let t = 0; t < 64; t++) out[a + t] += coef * b.values[j * KV + group + t];
        }
      }
    }
    return out;
  }
  async function forward(ids, pos, capture) {
    const n = ids.length,
      stride = 2 * WIDTH + FF + HEADS * (pos + 1);
    const output = capture ? new Float32Array(VOCAB + LAYERS * stride) : null;
    const x = new Float32Array(n * WIDTH);
    ids.forEach((id, i) => readEmbedding(embed, id, x.subarray(i * WIDTH)));
    for (const [layer, b] of block.entries()) {
      const base = VOCAB + layer * stride;
      const normalized = norm(x, b.att);
      const attention = attend(
        b,
        n,
        pos,
        mm(b.q, normalized, n),
        mm(b.k, normalized, n),
        mm(b.v, normalized, n),
        output?.subarray(base + 2 * WIDTH + FF),
      );
      const mix = mm(b.o, attention, n);
      for (let i = 0; i < x.length; i++) x[i] += 0.22 * mix[i];
      const mid = norm(x, b.ff),
        gate = mm(b.gate, mid, n),
        up = mm(b.up, mid, n);
      for (let i = 0; i < gate.length; i++)
        gate[i] = ((b.fm[i % FF] * gate[i]) / (1 + Math.exp(-gate[i]))) * up[i];
      const update = mm(b.down, gate, n);
      for (let i = 0; i < x.length; i++) x[i] += 0.22 * update[i];
      if (capture) {
        output.set(x, base);
        output.set(attention, base + WIDTH);
        output.set(gate, base + 2 * WIDTH);
      }
    }
    if (capture) output.set(mm(tensors['token_embd.weight'], norm(x, finalGain), 1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    return output;
  }
  return { forward, masks, tokenizer: tokenizerState };
}
