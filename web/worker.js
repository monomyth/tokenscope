'use strict';
importScripts('checksums.js', 'model.js', 'gpu.js', 'cpu.js', 'tools.js');
let engine,
  active = null,
  backend;
const f32 = new Float32Array(1),
  u32 = new Uint32Array(f32.buffer);
function half(v) {
  f32[0] = v;
  const q = u32[0],
    sign = (q >>> 16) & 32768;
  let exp = (q >>> 23) & 255,
    frac = q & 0x7fffff;
  if (exp < 103) return sign;
  if (exp > 142) return sign | 31743;
  if (exp < 113) {
    frac = (frac | 0x800000) >> (113 - exp);
    exp = 112;
  }
  return sign | (((exp - 112) << 10) + ((frac + 4096) >> 13));
}
function compact(data) {
  if (typeof Float16Array !== 'undefined') return new Float16Array(data).buffer;
  const result = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) result[i] = half(data[i]);
  return result.buffer;
}
const frames = new Map();
let frameBytes = 0;
const budgetBytes = 512 * 1024 * 1024;
function frameOf(out, pos, key) {
  const n = pos + 1,
    stride = WIDTH * 2 + FF + HEADS * n;
  const bins = new Uint16Array(40 * 378);
  let dest = 0;
  const rms = (p, size) => {
    let ss = 0;
    for (let i = p; i < p + size; i++) ss += out[i] * out[i];
    if (!Number.isFinite(ss)) throw Error('Invalid activation detected. Reload before trying again.');
    bins[dest++] = half(Math.sqrt(ss / size));
  };
  let rowError = 0;
  for (let l = 0; l < 40; l++) {
    const r = VOCAB + l * stride;
    rms(r, WIDTH);
    for (let i = 0; i < 128; i++) rms(r + i * 20, 20);
    for (let i = 0; i < 40; i++) rms(r + WIDTH + i * 64, 64);
    rms(r + 2 * WIDTH, FF);
    for (let i = 0; i < 128; i++) rms(r + 2 * WIDTH + i * 64, 64);
    for (let h = 0; h < 40; h++) {
      const a = r + 2 * WIDTH + FF + h * n;
      let peak = -1,
        best = -1,
        sum = 0;
      for (let j = 0; j < n; j++) {
        const v = out[a + j];
        sum += v;
        if (v > peak) {
          peak = v;
          best = j;
        }
      }
      rowError = Math.max(rowError, Math.abs(sum - 1));
      bins[dest++] = half(peak);
      bins[dest++] = best;
    }
  }
  if (!Number.isFinite(rowError) || rowError > 0.004) throw Error('Attention normalization failed.');
  const buffer = compact(out.subarray(VOCAB));
  while (frameBytes + buffer.byteLength > budgetBytes) {
    const oldest = frames.keys().next().value;
    frameBytes -= frames.get(oldest).byteLength;
    frames.delete(oldest);
  }
  frames.set(key, buffer);
  frameBytes += buffer.byteLength;
  return { key, bins: btoa(String.fromCharCode(...new Uint8Array(bins.buffer))), rowError, position: pos };
}
function sample(out, tokenizer) {
  const best = [-1, -1, -1, -1];
  for (let i = 0; i < VOCAB; i++) {
    if (best[3] >= 0 && out[i] <= out[best[3]]) continue;
    let j = 3;
    while (j > 0 && (best[j - 1] < 0 || out[i] > out[best[j - 1]])) {
      best[j] = best[j - 1];
      j--;
    }
    best[j] = i;
  }
  let sum = 0;
  for (let i = 0; i < VOCAB; i++) sum += Math.exp((out[i] - out[best[0]]) * 0.1);
  if (!Number.isFinite(sum)) throw Error('Invalid model output. The GPU may have run out of memory.');
  const top = best.map((id) => [tokenizer.pieces[id], (out[id] - out[best[0]]) * 0.1 - Math.log(sum)]);
  return { id: best[0], piece: top[0][0], lp: top[0][1], top };
}
async function generate(id, body) {
  if (active) throw Error('A run is already active');
  active = id;
  const start = performance.now();
  const emit = (event, values = {}) =>
    postMessage({ type: 'event', id, data: { event, ms: Math.round(performance.now() - start), ...values } });
  const { topic, prompt, edits = [], budget } = body;
  if (!Object.hasOwn(topics, topic) || budget < 1 || budget > 7 || !Number.isInteger(budget))
    throw Error('Invalid topic or call limit');
  const { instruction, tools } = topics[topic];
  const inventory = topic === 'agents' ? { shelf: body.stock, parcel: 0, inspected: false } : null;
  const messages = [
    { role: 'system', content: instruction },
    { role: 'user', content: prompt },
  ];
  const session = { topic, inventory };
  emit('start', {
    model: 'granite4.1:3b',
    engine: backend,
    prompt,
    inventory,
    tools,
    edits,
    instruction,
    topic,
    budget,
  });
  engine.masks(edits);
  const tokenizer = engine.tokenizer;
  let evaluated = [],
    calls = 0,
    count = 0,
    review = false;
  for (let turn = 1; turn <= budget + 2; turn++) {
    const checking = topic === 'reasoning',
      allowed = calls < budget && (!checking || review);
    const purpose =
      checking && turn === 1
        ? 'Proposal'
        : checking && !calls
          ? 'Check'
          : topic === 'agents'
            ? 'Decision'
            : topic === 'coding' && turn === 1
              ? 'Code'
              : turn === 1
                ? 'Request'
                : 'Response';
    const available = allowed ? tools : [];
    emit('turn', { turn, model: 'granite4.1:3b', available: !!available.length, purpose });
    const ids = tokenizer.encode(template(messages, available));
    if (ids.length >= WINDOW)
      throw Error('The browser context is full. Shorten the prompt or lower the call limit.');
    const promptLength = ids.length;
    emit('context', {
      turn,
      edits,
      ids,
      pieces: ids.map((i) => tokenizer.pieces[i]),
      layers: 40,
      heads: 40,
      width: WIDTH,
      ff: FF,
      headWidth: 64,
      kvHeads: 8,
    });
    let pos = 0;
    while (pos + 1 < ids.length && evaluated[pos] === ids[pos]) pos++;
    while (pos + 1 < ids.length) {
      if (active !== id) return;
      const batch = ids.slice(pos, Math.min(pos + BATCH, ids.length - 1));
      await engine.forward(batch, pos, false);
      pos += batch.length;
      postMessage({ type: 'progress', id, message: 'Reading context · ' + pos + ' / ' + ids.length });
    }
    const tokenStart = performance.now();
    let answer = '',
      pending = '',
      inTool = false,
      reason = 'length',
      emitted = 0;
    const proposed = [],
      utf8 = new TextDecoder();
    const limit = Math.min(WINDOW - pos, topic === 'coding' ? 512 : 320);
    for (let i = 0; i < limit; i++, pos++) {
      if (active !== id) return;
      const input = ids[pos],
        out = await engine.forward([input], pos, true);
      if (active !== id) return;
      const t = sample(out, tokenizer);
      if (t.id === tokenizer.stop) {
        reason = 'stop';
        break;
      }
      const frame = frameOf(out, pos, 'gpu-' + id + '-' + turn + '-' + pos);
      t.frame = { ...frame, id: t.id, input };
      const control = t.piece === '<tool_call>' || t.piece === '</tool_call>';
      const visible = inTool || control ? '' : utf8.decode(tokenizer.raw[t.id], { stream: true });
      emit('delta', { turn, text: visible, tokens: [t] });
      ids.push(t.id);
      answer += visible;
      emitted++;
      count++;
      if (t.piece === '<tool_call>' && allowed) {
        inTool = true;
        pending = '';
      } else if (t.piece === '</tool_call>' && inTool) {
        inTool = false;
        let fn;
        try {
          fn = JSON.parse(pending);
        } catch {
          throw Error('Invalid tool JSON from Granite. No action taken.');
        }
        if (typeof fn?.name !== 'string') throw Error('Granite did not supply a tool name.');
        const name = fn.name,
          args = fn.arguments;
        proposed.push({ name, args });
        emit('proposal', { turn, name, args, id: 't' + turn + '-' + proposed.length });
      } else if (inTool) pending += t.piece;
    }
    evaluated = ids.slice(0, pos + (reason === 'stop' ? 1 : 0));
    emit('usage', {
      turn,
      input: promptLength,
      count: emitted,
      eval_ns: Math.round((performance.now() - tokenStart) * 1e6),
      reason,
    });
    if (inTool) throw Error('Incomplete tool request. No action taken.');
    if (checking && !review && !proposed.length && reason === 'stop') {
      review = true;
      messages[0].content =
        'Solve the original request independently. Call calculate for the final numerical expression if applicable. Use the exact tool result in the final answer. Give one brief explanation, no extra calculations.';
      emit('review', { turn, instruction: messages[0].content });
      continue;
    }
    if (!proposed.length || reason === 'length') {
      if (!answer.trim() && reason === 'stop') throw Error('The model returned no visible output.');
      emit('done', { turn, count, calls, reason, inventory });
      return;
    }
    messages.push({ role: 'assistant', content: answer, calls: proposed });
    for (const { name, args } of proposed) {
      if (calls >= budget) {
        emit('rejected', { turn, name, result: { error: 'Call budget exhausted' } });
        emit('done', { turn, count, calls, reason: 'budget', inventory });
        return;
      }
      emit('dispatch', { turn, name, args, ordinal: ++calls });
      const t = performance.now();
      let kind = 'result',
        result;
      try {
        result = executeTool(session, name, args);
      } catch (e) {
        kind = 'rejected';
        result = { error: e.message };
      }
      emit(kind, {
        turn,
        name,
        result,
        ordinal: calls,
        elapsed_us: Math.round((performance.now() - t) * 1000),
      });
      messages.push({ role: 'tool', content: JSON.stringify(result) });
    }
    if (calls >= budget)
      messages.push({
        role: 'user',
        content:
          'The call limit has been reached. No further actions are allowed. Summarize only the confirmed results and identify anything not verified.',
      });
  }
  throw Error('Turn limit reached');
}
onmessage = async ({ data }) => {
  const { type, id } = data;
  try {
    if (type === 'check') {
      let gpu = true;
      try {
        await gpuAvailable();
      } catch {
        gpu = false;
      }
      let available = 0;
      try {
        const cache = await caches.open(cacheName);
        available = (await cache.keys()).length;
      } catch {}
      postMessage({ type: 'available', gpu, available, total: CHUNKS.length });
    } else if (type === 'load') {
      backend = data.cpu ? 'WASM CPU' : 'WebGPU';
      engine = await (data.cpu ? makeCPU : makeGPU)(data.file, (bytes, total) =>
        postMessage({ type: 'loading', bytes, total }),
      );
      postMessage({ type: 'ready' });
    } else if (type === 'clear') {
      if ('caches' in self) await caches.delete(cacheName);
      postMessage({ type: 'cleared' });
    } else if (type === 'cancel') {
      if (id === active) active = null;
    } else if (type === 'run') {
      if (!engine || active) throw Error('GPU is busy or not ready');
      await generate(id, data.body);
      if (active === id) {
        active = null;
        postMessage({ type: 'finish', id });
      }
    } else if (type === 'frame') {
      const bin = frames.get(data.key);
      if (!bin || data.layer < 0 || data.layer >= 40)
        throw Error('Full frame expired. Run again for all coordinates.');
      const stride = bin.byteLength / LAYERS,
        layer = bin.slice(data.layer * stride, (data.layer + 1) * stride);
      postMessage({ type: 'frame', id, layer }, [layer]);
    }
  } catch (e) {
    if (active === id) active = null;
    postMessage({ type: 'failure', source: type, id, message: e.message || String(e) });
  }
};
