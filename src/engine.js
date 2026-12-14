// TinyStories 260K. Read the original little-endian llama2.c checkpoint directly.
// Only learned tensors count as weights. The final 4096 floats are a RoPE cache.
function createModel(checkpoint, vocabulary) {
  const [width, hidden, depth, heads, groups, vocab, context] = new Int32Array(checkpoint, 0, 7);
  if ([width, hidden, depth, heads, groups, vocab, context].join() !== '64,172,5,8,4,512,512') {
    throw new Error('Expected the original stories260K model.');
  }
  const size = width / heads,
    kv = groups * size;
  let offset = 28;
  function take(count) {
    const values = new Float32Array(checkpoint, offset, count);
    offset += values.byteLength;
    return values;
  }
  const embedding = take(width * vocab);
  const blocks = Array.from({ length: depth }, () => ({}));
  const layout = {
    attGain: width,
    query: width * width,
    key: width * kv,
    value: width * kv,
    out: width * width,
    ffGain: width,
    gate: width * hidden,
    down: hidden * width,
    up: width * hidden,
  };
  for (const [key, count] of Object.entries(layout)) {
    for (const block of blocks) block[key] = take(count);
  }
  const finalGain = take(width);
  const params = (offset - 28) / 4;

  const tok = new DataView(vocabulary);
  const pieces = [],
    scores = [],
    ids = new Map();
  const decoder = new TextDecoder(),
    encoder = new TextEncoder();
  for (let i = 0, pos = 4; i < vocab; i++) {
    const length = tok.getUint32(pos + 4, true);
    const piece = decoder.decode(new Uint8Array(vocabulary, pos + 8, length));
    scores.push(tok.getFloat32(pos, true));
    pieces.push(piece);
    ids.set(piece, i);
    pos += length + 8;
  }

  // SentencePiece BPE: a leading space after BOS, UTF-8 fallback, leftmost ties.
  function encode(text) {
    const tokens = [1];
    if (text) tokens.push(ids.get(' '));
    for (const ch of text) {
      if (ids.has(ch)) tokens.push(ids.get(ch));
      else for (const byte of encoder.encode(ch)) tokens.push(byte + 3);
    }
    for (;;) {
      let max = -Infinity,
        pair = -1,
        merged;
      for (let j = 1; j < tokens.length - 1; j++) {
        const id = ids.get(pieces[tokens[j]] + pieces[tokens[j + 1]]);
        if (id !== undefined && scores[id] > max) {
          max = scores[id];
          pair = j;
          merged = id;
        }
      }
      if (pair === -1) return tokens;
      tokens.splice(pair, 2, merged);
    }
  }

  function decode(tokens) {
    const bytes = [];
    for (const id of tokens) {
      if (id < 3) continue;
      if (id < 259) bytes.push(id - 3);
      else bytes.push(...encoder.encode(pieces[id]));
    }
    return decoder.decode(Uint8Array.from(bytes)).replace(/^ /, '');
  }

  // Both possible input widths (64 and 172) are multiples of four.
  // The ordered additions preserve the reference dot-product rounding.
  function multiply(matrix, vector) {
    const cols = vector.length;
    const result = new Float32Array(matrix.length / cols);
    for (let r = 0, p = 0; r < result.length; r++) {
      let sum = 0;
      for (let c = 0; c < cols; c += 4, p += 4) {
        sum += matrix[p] * vector[c];
        sum += matrix[p + 1] * vector[c + 1];
        sum += matrix[p + 2] * vector[c + 2];
        sum += matrix[p + 3] * vector[c + 3];
      }
      result[r] = sum;
    }
    return result;
  }

  function normalize(x, gain) {
    let sum = 0;
    const result = new Float32Array(width);
    for (let i = 0; i < width; i++) sum += x[i] * x[i];
    const scale = 1 / Math.sqrt(sum / width + 1e-5);
    for (let i = 0; i < width; i++) result[i] = x[i] * gain[i] * scale;
    return result;
  }

  const phase = new Float64Array(context * size);
  for (let p = 0; p < context; p++)
    for (let i = 0; i < size; i += 2) {
      const angle = p * 10000 ** (-i / size);
      phase[p * size + i] = Math.cos(angle);
      phase[p * size + i + 1] = Math.sin(angle);
    }
  function rotate(x, position) {
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i += 2) {
      const j = position * size + (i % size);
      y[i] = x[i] * phase[j] - x[i + 1] * phase[j + 1];
      y[i + 1] = x[i] * phase[j + 1] + x[i + 1] * phase[j];
    }
    return y;
  }
  function softmax(logits, temp = 1, result = new Float32Array(logits.length)) {
    let peak = -Infinity,
      sum = 0;
    for (let i = 0; i < logits.length; i++) if (logits[i] > peak) peak = logits[i];
    for (let i = 0; i < logits.length; i++) {
      const w = Math.exp((logits[i] - peak) / temp);
      sum += w;
      result[i] = w;
    }
    for (let i = 0; i < logits.length; i++) result[i] /= sum;
    return result;
  }

  function classify(x) {
    const final = normalize(x, finalGain);
    return { final, logits: multiply(embedding, final) };
  }

  function attend(history, l, x, muted) {
    const position = history.length,
      w = blocks[l];
    const norm = normalize(x, w.attGain);
    const query = multiply(w.query, norm),
      key = multiply(w.key, norm);
    const q = rotate(query, position),
      k = rotate(key, position),
      v = multiply(w.value, norm);
    const mix = new Float32Array(width),
      attention = [];
    for (let h = 0; h < heads; h++) {
      const start = h * size;
      const group = Math.floor((h * groups) / heads) * size;
      const dots = new Float32Array(position + 1);
      for (let j = 0; j <= position; j++) {
        const keys = j === position ? k : history[j].layers[l].k;
        let dot = 0;
        for (let i = 0; i < size; i++) dot += q[start + i] * keys[group + i];
        dots[j] = dot / Math.sqrt(size);
      }
      const weights = softmax(dots, 1, dots);
      attention.push(weights);
      if (muted.has(l * heads + h)) continue;
      for (let j = 0; j <= position; j++) {
        const values = j === position ? v : history[j].layers[l].v;
        for (let i = 0; i < size; i++) mix[start + i] += values[group + i] * weights[j];
      }
    }
    return { norm, query, key, q, k, v, attention, mix };
  }

  // An optional unmodified trace must cover this exact prefix. An intervention
  // only changes the computation from its first muted head's output onward.
  function step(history, token, muted = new Set(), baseline) {
    const position = history.length;
    if (position >= context) throw new Error('Context full');
    const prior = baseline?.[position];
    const first = prior && muted.size ? Math.floor(Math.min(...muted) / heads) : 0;
    const layers = prior ? prior.layers.slice(0, first) : [];
    let x = first ? layers[first - 1].output : embedding.subarray(width * token, width * (token + 1));
    for (let l = first; l < depth; l++) {
      const w = blocks[l];
      let attention;
      if (prior && l === first) {
        const saved = prior.layers[l];
        const mix = saved.mix.slice();
        for (let h = 0; h < heads; h++) {
          if (muted.has(l * heads + h)) mix.fill(0, h * size, (h + 1) * size);
        }
        attention = { ...saved, mix };
      } else {
        attention = attend(history, l, x, muted);
      }
      const result = finish(w, x, attention.mix);
      layers.push({ ...attention, input: x, ...result });
      x = result.output;
    }
    return { token, layers, ...classify(x) };
  }

  function finish(w, x, mix) {
    const att = multiply(w.out, mix);
    const mid = new Float32Array(width),
      output = new Float32Array(width);
    for (let i = 0; i < width; i++) mid[i] = x[i] + att[i];
    const ffNorm = normalize(mid, w.ffGain);
    const gate = multiply(w.gate, ffNorm),
      up = multiply(w.up, ffNorm);
    const active = new Float32Array(hidden);
    for (let i = 0; i < hidden; i++) active[i] = (gate[i] / (1 + Math.exp(-gate[i]))) * up[i];
    const ff = multiply(w.down, active);
    for (let i = 0; i < width; i++) output[i] = mid[i] + ff[i];
    return { att, mid, ffNorm, gate, up, active, ff, output };
  }

  // For one head intervention we need only the last position's logits.
  // Earlier positions never need the final block's output, only its K/V.
  function scanHead(base, id) {
    const layer = id >> 3,
      start = (id % 8) * size,
      last = base.length - 1;
    const history = [];
    const mask = new Set();
    let x;
    for (let p = layer === depth - 1 ? last : 0; p <= last; p++) {
      const saved = base[p].layers[layer],
        mix = saved.mix.slice();
      mix.fill(0, start, start + size);
      x = finish(blocks[layer], saved.input, mix).output;
      const layers = [];
      for (let l = layer + 1; l < depth; l++) {
        if (l === depth - 1 && p !== last) {
          const w = blocks[l],
            n = normalize(x, w.attGain);
          layers[l] = { k: rotate(multiply(w.key, n), p), v: multiply(w.value, n) };
        } else {
          const a = attend(history, l, x, mask);
          layers[l] = { k: a.k, v: a.v };
          x = finish(blocks[l], x, a.mix).output;
        }
      }
      history.push({ layers });
    }
    return classify(x).logits;
  }

  function run(tokens, muted, baseline) {
    const history = [];
    for (const token of tokens) history.push(step(history, token, muted, baseline));
    return history;
  }
  return {
    encode,
    decode,
    step,
    run,
    pieces,
    classify,
    scanHead,
    softmax,
    embedding,
    blocks,
    checkpoint,
    vocabulary,
    finalGain,
    width,
    hidden,
    depth,
    heads,
    groups,
    vocab,
    context,
    params,
  };
}
if (typeof module !== 'undefined') module.exports = createModel;
