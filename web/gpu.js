// WebGPU forward pass for the pinned Q4_K_M Granite 4.1 3B architecture.
// Four contiguous weights per invocation, 64 lanes per GGUF superblock.
// The GGUF quantization layout follows ggml-quants.c (MIT, see NOTICE).
const WIDTH = 2560,
  FF = 8192,
  KV = 512,
  HEADS = 40,
  LAYERS = 40,
  VOCAB = 100352;
const WINDOW = 1536,
  BATCH = 32;
const params =
  'struct Options { start:u32, n:u32, _p:u32, _q:u32 }; @group(0) @binding(0) var<uniform> opt:Options;';
const quant = `
@group(0) @binding(1) var<storage,read> w:array<u32>;
@group(0) @binding(2) var<storage,read> x:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> y:array<f32>;
fn byteAt(offset:u32)->u32 {return (w[offset>>2u] >> ((offset&3u)*8u)) & 255u;}
fn word(offset:u32)->u32 {
 let i=offset>>2u;
 if((offset&2u)==0u){return w[i];}
 return (w[i]>>16u)|(w[i+1u]<<16u);
}
fn q4(block:u32, lane:u32)->vec4f {
 let p=block*36u;
 let dm=unpack2x16float(w[p]);
 let j=lane>>3u;
 let s=w[p+1u];let m=w[p+2u];let b=w[p+3u];
 let shift=(j&3u)*8u;
 let d=(s>>shift)&255u;let z=(m>>shift)&255u;let rest=(b>>shift)&255u;
 let sc=select(d&63u,(rest&15u)|((d>>6u)<<4u),j>=4u);
 let mn=select(z&63u,((rest>>4u)&15u)|((z>>6u)<<4u),j>=4u);
 let q=w[p+4u+(j>>1u)*8u+(lane&7u)]>>((j&1u)*4u);
 let codes=(vec4u(q)>>vec4u(0,8,16,24))&vec4u(15);
 return vec4f(codes)*(dm.x*f32(sc))-vec4f(dm.y*f32(mn));
}
fn q6(block:u32, lane:u32)->vec4f {
 let p=block*210u;
 let group=lane>>5u;let k=(lane>>3u)&3u;let l=(lane&7u)*4u;
 let lo=word(p+64u*group+32u*(k&1u)+l)>>((k>>1u)*4u);
 let hi=word(p+128u+32u*group+l)>>(k*2u);
 let bits=(lo&0x0f0f0f0fu)|((hi&0x03030303u)<<4u);
 let codes=(vec4u(bits)>>vec4u(0,8,16,24))&vec4u(63);
 let sc=bitcast<i32>(byteAt(p+192u+(lane>>2u))<<24u)>>24u;
 let d=unpack2x16float(w[(p+208u)>>2u]);
 return (vec4f(codes)-vec4f(32.))*f32(sc)*select(d.x,d.y,(p&2u)>0u);
}`;
function multiplySource(type, cols, batch) {
  const tiles = cols / 256;
  const repeats = (cb) => Array.from({ length: batch }, (_, i) => cb(i)).join('\n');
  // Prefill reuses a single dequantization across up to eight token vectors.
  return (
    params +
    quant +
    `
  ${repeats((i) => 'var<workgroup> partial' + i + ':array<f32,64>;')}
  @compute @workgroup_size(64)
  fn main(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) lane:u32){
    let start=wg.y*${batch}u;
    ${repeats((i) => 'var acc' + i + '=0.;')}
    for(var j=0u;j<${tiles}u;j++){
      let values=q${type === 12 ? 4 : 6}(wg.x*${tiles}u+j,lane);
      let offset=start*${cols / 4}u+j*64u+lane;
      ${repeats((i) => 'acc' + i + '+=dot(values,x[offset+' + (i * cols) / 4 + 'u]);')}
    }
    ${repeats((i) => 'partial' + i + '[lane]=acc' + i + ';')}
    for(var step=32u;step>0u;step>>=1u){
      workgroupBarrier();
      if(lane<step){${repeats((i) => 'partial' + i + '[lane]+=partial' + i + '[lane+step];')}}
    }
    if(lane==0u){
      let rows=arrayLength(&y)/${batch === 1 ? '1u' : BATCH + 'u'};
      ${repeats((i) => 'if(start+' + i + 'u<opt.n){y[(start+' + i + 'u)*rows+wg.x]=partial' + i + '[0];}')}
    }
  }`
  );
}
const normalizeSource =
  params +
  `
@group(0) @binding(1) var<storage,read> x:array<vec4f>;
@group(0) @binding(2) var<storage,read> gain:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> out:array<vec4f>;
var<workgroup> sum:array<f32,128>;
@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) lane:u32){
  let offset=640u*wg.x;
  var s=0.;
  for(var i=lane;i<640u;i+=128u){let v=x[offset+i];s+=dot(v,v);}
  sum[lane]=s;
  for(var j=64u;j>0u;j>>=1u){workgroupBarrier();if(lane<j){sum[lane]+=sum[lane+j];}}
  workgroupBarrier();
  let scale=inverseSqrt(sum[0]/2560.+0.00001);
  for(var i=lane;i<640u;i+=128u){out[offset+i]=x[offset+i]*gain[i]*scale;}
}`;
const rotateSource =
  params +
  `
@group(0) @binding(1) var<storage,read_write> q:array<vec2f>;
@group(0) @binding(2) var<storage,read> k:array<vec2f>;
@group(0) @binding(3) var<storage,read> v:array<vec2f>;
@group(0) @binding(4) var<storage,read_write> keys:array<vec2f>;
@group(0) @binding(5) var<storage,read_write> values:array<vec2f>;
fn rotate(x:vec2f,cs:vec2f)->vec2f{return vec2f(x.x*cs.x-x.y*cs.y,x.x*cs.y+x.y*cs.x);}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) p:vec3u){
  let i=p.x;let pos=opt.start+p.y;
  let angle=f32(pos)*pow(10000000.,-f32(i%32u)/32.);
  let cs=vec2f(cos(angle),sin(angle));
  q[p.y*1280u+i]=rotate(q[p.y*1280u+i],cs);
  if(i<256u){
    keys[pos*256u+i]=rotate(k[p.y*256u+i],cs);
    values[pos*256u+i]=v[p.y*256u+i];
  }
}`;
const attentionSource =
  params +
  `
@group(0) @binding(1) var<storage,read> q:array<vec4f>;
@group(0) @binding(2) var<storage,read> keys:array<vec4f>;
@group(0) @binding(3) var<storage,read> values:array<f32>;
@group(0) @binding(4) var<storage,read_write> outputs:array<f32>;
@group(0) @binding(5) var<storage,read_write> row:array<f32>;
@group(0) @binding(6) var<storage,read> mask:array<f32>;
var<workgroup> scores:array<f32,${WINDOW}>;
var<workgroup> reduce:array<f32,64>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) lane:u32){
  let pos=opt.start+wg.y;let head=wg.x;let group=head/5u;
  var peak=-1e30;
  for(var j=lane;j<=pos;j+=64u){
    var acc=0.;
    for(var i=0u;i<16u;i++){acc+=dot(q[wg.y*640u+head*16u+i],keys[j*128u+group*16u+i]);}
    scores[j]=acc/64.; peak=max(peak,scores[j]);
  }
  reduce[lane]=peak;
  for(var step=32u;step>0u;step>>=1u){workgroupBarrier();if(lane<step){reduce[lane]=max(reduce[lane],reduce[lane+step]);}}
  workgroupBarrier();peak=reduce[0];
  workgroupBarrier();var sum=0.;
  for(var j=lane;j<=pos;j+=64u){scores[j]=exp(scores[j]-peak);sum+=scores[j];}
  reduce[lane]=sum;
  for(var step=32u;step>0u;step>>=1u){workgroupBarrier();if(lane<step){reduce[lane]+=reduce[lane+step];}}
  workgroupBarrier();sum=reduce[0];
  if(opt.n==1u){for(var j=lane;j<=pos;j+=64u){row[head*(pos+1u)+j]=scores[j]/sum;}}
  var result=0.;
  for(var j=0u;j<=pos;j++){result+=values[j*512u+group*64u+lane]*scores[j];}
  outputs[wg.y*2560u+head*64u+lane]=result/sum*mask[head];
}`;
const addSource =
  params +
  `
@group(0) @binding(1) var<storage,read_write> x:array<vec4f>;
@group(0) @binding(2) var<storage,read> residual:array<vec4f>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) i:vec3u){x[i.x]+=residual[i.x]*0.22;}`;
const activateSource =
  params +
  `
@group(0) @binding(1) var<storage,read_write> gate:array<f32>;
@group(0) @binding(2) var<storage,read> up:array<f32>;
@group(0) @binding(3) var<storage,read> mask:array<f32>;
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) i:vec3u){
  let g=gate[i.x]; gate[i.x]=g/(1.+exp(-g))*up[i.x]*mask[i.x%8192u];
}`;

async function gpuAvailable() {
  if (!navigator.gpu)
    throw Error('WebGPU is unavailable. Try a current browser with hardware acceleration enabled.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter)
    throw Error('A hardware WebGPU adapter is required.');
  if (adapter.limits.maxStorageBufferBindingSize < 105369600)
    throw Error('The GPU cannot bind this model’s largest weight matrix.');
  return adapter;
}
async function makeGPU(file, progress) {
  const adapter = await gpuAvailable(),
    device = await adapter.requestDevice();
  let failure;
  device.lost.then((info) => (failure = Error(info.message || 'GPU connection lost. Reload and try again.')));
  device.onuncapturederror = (e) => {
    failure = e.error;
  };
  const check = () => {
    if (failure) throw failure;
  };
  const queue = device.queue;
  const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  const alloc = (bytes, usage = storage) => device.createBuffer({ size: bytes, usage });
  const floats = (n) => alloc(n * 4);
  const config = alloc(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const pipes = {},
    groups = new Map();
  async function pipeline(name, code) {
    const module = device.createShaderModule({ code });
    const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (errors.length) throw Error(name + ': ' + errors.map((m) => m.lineNum + ' ' + m.message).join(' '));
    pipes[name] = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module, entryPoint: 'main' },
    });
  }
  const compile = [
    pipeline('norm', normalizeSource),
    pipeline('rotate', rotateSource),
    pipeline('attention', attentionSource),
    pipeline('add', addSource),
    pipeline('act', activateSource),
  ];
  for (const type of [12, 14])
    for (const cols of [WIDTH, FF])
      for (const step of [1, 8])
        compile.push(pipeline(type + '-' + cols + '-' + step, multiplySource(type, cols, step)));
  await Promise.all(compile);
  check();
  let tensors, tokenizerState, embed;
  let segments;
  await loadCheckpoint(
    file,
    async (offset, data) => {
      if (!offset) {
        const parsed = parseGGUF(data);
        tokenizerState = tokenizer(parsed.meta);
        tensors = parsed.tensors;
        const e = tensors['token_embd.weight'];
        embed = new Uint8Array(e.bytes);
        segments = Object.values(tensors).filter((t) => t !== e);
        for (let i = 0; i < 2; i++) {
          const t = {
            ...e,
            start: e.start + (e.bytes / 2) * i,
            bytes: e.bytes / 2,
            shape: [WIDTH, VOCAB / 2],
          };
          tensors['lm' + i] = t;
          segments.push(t);
        }
        for (const t of segments) t.gpu = alloc(t.bytes);
      }
      for (const t of segments) {
        const start = Math.max(t.start, offset),
          end = Math.min(offset + data.length, t.start + t.bytes);
        if (end <= start) continue;
        const part = data.subarray(start - offset, end - offset);
        queue.writeBuffer(t.gpu, start - t.start, part);
        if (t.name === 'token_embd.weight') embed.set(part, start - tensors[t.name].start);
      }
      await queue.onSubmittedWorkDone();
      check();
    },
    progress,
  );
  const block = Array.from({ length: LAYERS }, (_, i) => {
    const get = (key) => tensors['blk.' + i + '.' + key + '.weight'];
    return {
      k: get('attn_k'),
      v: get('attn_v'),
      q: get('attn_q'),
      o: get('attn_output'),
      ff: get('ffn_norm'),
      att: get('attn_norm'),
      up: get('ffn_up'),
      gate: get('ffn_gate'),
      down: get('ffn_down'),
      hm: floats(HEADS),
      fm: floats(FF),
      keys: floats(WINDOW * KV),
      values: floats(WINDOW * KV),
    };
  });
  function masks(edits) {
    for (const [i, b] of block.entries()) {
      const h = new Float32Array(HEADS).fill(1),
        ff = new Float32Array(FF).fill(1);
      for (const e of edits)
        if (e.layer === i) {
          if (e.kind === 'layer') {
            h.fill(0);
            ff.fill(0);
          }
          if (e.kind === 'head') h[e.index] = 0;
          if (e.kind === 'neuron') ff[e.index] = 0;
        }
      queue.writeBuffer(b.hm, 0, h);
      queue.writeBuffer(b.fm, 0, ff);
    }
  }
  const x = floats(BATCH * WIDTH),
    norm = floats(BATCH * WIDTH),
    q = floats(BATCH * WIDTH),
    k = floats(BATCH * KV),
    v = floats(BATCH * KV);
  const heads = floats(BATCH * WIDTH),
    res = floats(BATCH * WIDTH),
    gate = floats(BATCH * FF),
    up = floats(BATCH * FF);
  const att = floats(WINDOW * HEADS),
    logits = [floats(VOCAB / 2), floats(VOCAB / 2)];
  const maxFloats = VOCAB + LAYERS * (WIDTH * 2 + FF + WINDOW * HEADS);
  const readback = alloc(4 * maxFloats, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  function dispatch(pass, key, op, bindings, nx, ny = 1) {
    const pipe = pipes[op],
      id = key + ':' + op;
    if (!groups.has(id)) {
      const entries = bindings.map((buffer, index) => ({ binding: index + 1, resource: { buffer } }));
      if (!['norm', 'act', 'add'].includes(op)) entries.unshift({ binding: 0, resource: { buffer: config } });
      groups.set(id, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries }));
    }
    pass.setPipeline(pipe);
    pass.setBindGroup(0, groups.get(id));
    pass.dispatchWorkgroups(nx, ny);
  }
  async function forward(ids, pos, capture) {
    const n = ids.length;
    if (n > BATCH || pos + n > WINDOW || n < 1 || (capture && n !== 1))
      throw Error('Context or batch length exceeded.');
    const input = new Float32Array(n * WIDTH);
    ids.forEach((id, i) => readEmbedding(embed, id, input.subarray(i * WIDTH)));
    queue.writeBuffer(x, 0, input);
    queue.writeBuffer(config, 0, new Uint32Array([pos, n, 0, 0]));
    const enc = device.createCommandEncoder(),
      step = n === 1 ? 1 : 8;
    let pass;
    const mat = (id, t, from, to) =>
      dispatch(
        pass,
        id,
        t.type + '-' + t.shape[0] + '-' + step,
        [t.gpu, from, to],
        t.shape[1],
        Math.ceil(n / step),
      );
    const stride = 2 * WIDTH + FF + HEADS * (pos + 1);
    for (const [i, b] of block.entries()) {
      pass = enc.beginComputePass();
      dispatch(pass, 'a' + i, 'norm', [x, b.att.gpu, norm], n);
      mat('q' + i, b.q, norm, q);
      mat('k' + i, b.k, norm, k);
      mat('v' + i, b.v, norm, v);
      dispatch(pass, 'r' + i, 'rotate', [q, k, v, b.keys, b.values], 10, n);
      dispatch(pass, 'h' + i, 'attention', [q, b.keys, b.values, heads, att, b.hm], HEADS, n);
      mat('o' + i, b.o, heads, res);
      dispatch(pass, 'res', 'add', [x, res], 5 * n);
      dispatch(pass, 'f' + i, 'norm', [x, b.ff.gpu, norm], n);
      mat('g' + i, b.gate, norm, gate);
      mat('u' + i, b.up, norm, up);
      dispatch(pass, 'ac' + i, 'act', [gate, up, b.fm], 64 * n);
      mat('d' + i, b.down, gate, res);
      dispatch(pass, 'res', 'add', [x, res], 5 * n);
      pass.end();
      if (capture) {
        let dst = 4 * (VOCAB + i * stride);
        for (const [src, len] of [
          [x, WIDTH],
          [heads, WIDTH],
          [gate, FF],
          [att, HEADS * (pos + 1)],
        ]) {
          enc.copyBufferToBuffer(src, 0, readback, dst, len * 4);
          dst += len * 4;
        }
      }
    }
    if (capture) {
      pass = enc.beginComputePass();
      dispatch(pass, 'final', 'norm', [x, tensors['output_norm.weight'].gpu, norm], 1);
      for (let h = 0; h < 2; h++) mat('lm' + h, tensors['lm' + h], norm, logits[h]);
      pass.end();
      for (let h = 0; h < 2; h++) enc.copyBufferToBuffer(logits[h], 0, readback, h * VOCAB * 2, VOCAB * 2);
    }
    queue.submit([enc.finish()]);
    if (!capture) {
      await queue.onSubmittedWorkDone();
      check();
      return;
    }
    const len = VOCAB + LAYERS * stride;
    await readback.mapAsync(GPUMapMode.READ, 0, len * 4);
    const output = new Float32Array(readback.getMappedRange(0, len * 4)).slice();
    readback.unmap();
    check();
    return output;
  }
  return { forward, masks, tokenizer: tokenizerState };
}
