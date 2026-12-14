// TokenScope's browser decoder reads the unmodified IBM Q4_K_M checkpoint.
// Only metadata and the tied embedding table need to remain in CPU memory.
const MODEL_URL =
  'https://huggingface.co/ibm-granite/granite-4.1-3b-GGUF/resolve/ab4701481089b58a082ef63cc1cee738887293ff/granite-4.1-3b-Q4_K_M.gguf';
const FILE_BYTES = 2099501664,
  CHUNK_SIZE = 16 * 1024 * 1024;
const cacheName = 'tokenscope-ibm-granite-662b0626-v1';
const decoder = new TextDecoder();
function parseGGUF(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  let offset = 0;
  function number(size, kind) {
    const v = view[kind](offset, true);
    offset += size;
    return Number(v);
  }
  const u32 = () => number(4, 'getUint32'),
    u64 = () => number(8, 'getBigUint64');
  const str = () => {
    const n = u64(),
      pos = offset;
    offset += n;
    return decoder.decode(data.subarray(pos, offset));
  };
  function val(t) {
    if (t === 8) return str();
    if (t === 9) {
      const type = u32(),
        n = u64();
      return Array.from({ length: n }, () => val(type));
    }
    const [bytes, fn] = [
      [1, 'getUint8'],
      [1, 'getInt8'],
      [2, 'getUint16'],
      [2, 'getInt16'],
      [4, 'getUint32'],
      [4, 'getInt32'],
      [4, 'getFloat32'],
      [1, 'getUint8'],
      ,
      ,
      [8, 'getBigUint64'],
      [8, 'getBigInt64'],
      [8, 'getFloat64'],
    ][t];
    return number(bytes, fn);
  }
  if (u32() !== 0x46554747 || u32() !== 3) throw Error('Unexpected model header');
  const n = u64(),
    m = u64(),
    meta = {},
    tensors = {};
  for (let i = 0; i < m; i++) {
    const k = str();
    meta[k] = val(u32());
  }
  for (let i = 0; i < n; i++) {
    const name = str(),
      shape = Array.from({ length: u32() }, u64),
      type = u32(),
      start = u64();
    const bytes = shape.reduce((a, b) => a * b, 1) * { 0: 4, 12: 144 / 256, 14: 210 / 256 }[type];
    if (!Number.isSafeInteger(bytes)) throw Error('Unexpected quantization');
    tensors[name] = { name, shape, type, start, bytes };
  }
  for (const t of Object.values(tensors)) t.start += Math.ceil(offset / 32) * 32;
  if (
    meta['granite.block_count'] !== 40 ||
    meta['granite.embedding_length'] !== 2560 ||
    meta['granite.attention.head_count'] !== 40 ||
    meta['granite.attention.head_count_kv'] !== 8 ||
    meta['granite.feed_forward_length'] !== 8192 ||
    meta['granite.vocab_size'] !== 100352
  )
    throw Error('Granite architecture mismatch');
  return { meta, tensors };
}

function tokenizer(meta) {
  const tokens = meta['tokenizer.ggml.tokens'],
    ranks = new Map(meta['tokenizer.ggml.merges'].map((v, i) => [v, i]));
  const ids = new Map(tokens.map((v, i) => [v, i])),
    enc = new TextEncoder();
  let extra = 256;
  const byteChars = Array.from({ length: 256 }, (_, b) =>
    String.fromCharCode((b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174 ? b : extra++),
  );
  const bytes = new Map(byteChars.map((ch, i) => [ch, i]));
  const raw = tokens.map((s, i) => (i >= 100256 ? enc.encode(s) : Uint8Array.from(s, (c) => bytes.get(c))));
  const pieces = raw.map((v) => decoder.decode(v));
  const split =
    /'(?:s|t|re|ve|m|ll|d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}{1,3}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/giu;
  function encode(text) {
    const out = [];
    for (const chunk of text.split(
      /(<\|(?:start_of_role|end_of_role|end_of_text)\|>|<\/?(?:tool_(?:call|response)|tools|documents)>)/g,
    )) {
      if (!chunk) continue;
      if (chunk.startsWith('<') && ids.get(chunk) >= 100256) {
        out.push(ids.get(chunk));
        continue;
      }
      for (const [word] of chunk.matchAll(split)) {
        const units = Array.from(enc.encode(word), (b) => byteChars[b]);
        while (units.length > 1) {
          let best = Infinity,
            pair = -1;
          for (let i = 0; i < units.length - 1; i++) {
            const rank = ranks.get(units[i] + ' ' + units[i + 1]);
            if (rank < best) {
              best = rank;
              pair = i;
            }
          }
          if (pair < 0) break;
          units.splice(pair, 2, units[pair] + units[pair + 1]);
        }
        for (const item of units) {
          const id = ids.get(item);
          if (id === undefined) throw Error('Unknown BPE piece');
          out.push(id);
        }
      }
    }
    return out;
  }
  return { encode, raw, pieces, stop: meta['tokenizer.ggml.eos_token_id'] };
}
function halfValue(h) {
  const sign = h & 32768 ? -1 : 1,
    e = (h >> 10) & 31,
    m = h & 1023;
  return sign * (e ? (1024 + m) * 2 ** (e - 25) : m * 2 ** -24);
}
function readEmbedding(bytes, id, out) {
  let o = 0;
  for (let i = 0; i < 10; i++) {
    const b = (id * 10 + i) * 210;
    const d = halfValue(bytes[b + 208] | (bytes[b + 209] << 8)) * 12;
    for (let j = 0; j < 256; j++) {
      const g = j >> 7,
        k = (j >> 5) & 3,
        l = j & 31;
      const lo = (bytes[b + 64 * g + (k % 2) * 32 + l] >> (k >= 2 ? 4 : 0)) & 15;
      const hi = (bytes[b + 128 + 32 * g + l] >> (k * 2)) & 3;
      const scale = (bytes[b + 192 + (j >> 4)] << 24) >> 24;
      out[o++] = d * scale * ((lo | (hi << 4)) - 32);
    }
  }
}

async function verified(data, i) {
  if (data.byteLength !== Math.min(CHUNK_SIZE, FILE_BYTES - i * CHUNK_SIZE)) return false;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') === CHUNKS[i];
}

// Range requests bound memory. Partial downloads can resume from verified chunks.
// A failed cache write is nonfatal, for example in a private browsing window.
async function loadCheckpoint(file, accept, progress) {
  let cache;
  if (!file)
    try {
      cache = await caches.open(cacheName);
    } catch {}
  if (file && file.size !== FILE_BYTES)
    throw Error('Choose IBM Granite 4.1 3B Q4_K_M (2,099,501,664 bytes).');
  let cursor = 0,
    count = 0;
  async function part(i) {
    const start = i * CHUNK_SIZE,
      end = Math.min(FILE_BYTES, start + CHUNK_SIZE);
    const key = new URL('/tokenscope/model-cache/' + i, self.location.origin).href;
    let data;
    if (file) {
      data = await file.slice(start, end).arrayBuffer();
      if (!(await verified(data, i)))
        throw Error('File does not match IBM’s Granite 4.1 3B Q4_K_M checkpoint.');
    } else {
      if (cache) {
        const saved = await cache.match(key).catch(() => null);
        if (saved) {
          data = await saved.arrayBuffer();
          if (!(await verified(data, i))) data = null;
        }
      }
      if (!data) {
        let problem;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch(MODEL_URL + '?download=true&part=' + i, {
              credentials: 'omit',
              referrerPolicy: 'no-referrer',
              cache: 'no-store',
              headers: { Range: 'bytes=' + start + '-' + (end - 1) },
              signal: AbortSignal.timeout(120000),
            });
            if (r.status !== 206) {
              await r.body?.cancel();
              throw Error('Model server returned HTTP ' + r.status);
            }
            const block = await r.arrayBuffer();
            if (!(await verified(block, i))) throw Error('Model part ' + (i + 1) + ' failed its checksum');
            data = block;
            break;
          } catch (e) {
            problem = e;
            if (attempt !== 2) await new Promise((r) => setTimeout(r, 700 * (1 + attempt)));
          }
        }
        if (!data)
          throw Error(
            'Could not load part ' +
              (i + 1) +
              ' from Hugging Face. ' +
              problem.message +
              ' Retry or choose the GGUF file.',
          );
        if (cache)
          await cache.put(key, new Response(data)).catch(() => {
            cache = null;
          });
      }
    }
    await accept(start, new Uint8Array(data));
    count += end - start;
    progress(count, FILE_BYTES);
  }
  await part(cursor++);
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (cursor < CHUNKS.length) await part(cursor++);
    }),
  );
}
