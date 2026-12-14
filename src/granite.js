// Measurement layout, version 1. All indices are zero-based on the wire.
// The layer and head pickers use one-based labels.
const granite = {
  layer: 19,
  head: 0,
  mode: 'res',
  deep: false,
  solo: false,
  world: null,
  depth: null,
  sample: null,
  raw: null,
  ctrl: null,
  key: null,
  events: null,
  status: '',
  snapshots: new Map(),
  channel: 0,
};
const halfTable = Float32Array.from({ length: 65536 }, (_, u) => {
  const exponent = (u >> 10) & 31,
    fraction = u & 1023;
  return (
    (u & 32768 ? -1 : 1) *
    (exponent === 0
      ? fraction * 2 ** -24
      : exponent === 31
        ? fraction
          ? NaN
          : Infinity
        : (1 + fraction / 1024) * 2 ** (exponent - 15))
  );
});
function unpackGranite(str) {
  const chars = atob(str),
    raw = new Uint8Array(chars.length);
  for (let i = 0; i < raw.length; i++) raw[i] = chars.charCodeAt(i);
  const bits = new Uint16Array(raw.buffer);
  if (bits.length !== 40 * 378) throw Error('Unknown Granite tensor format');
  const array = new Float32Array(bits.length);
  for (let j = 0; j < bits.length; j++) array[j] = halfTable[bits[j]];
  return Array.from({ length: 40 }, (_, l) => {
    const j = l * 378,
      peak = [],
      key = [];
    for (let h = 0; h < 40; h++) {
      peak.push(array[j + 298 + 2 * h]);
      key.push(bits[j + 299 + 2 * h]);
    }
    return {
      rms: array[j],
      bins: array.subarray(j + 1, j + 129),
      energy: array.subarray(j + 129, j + 169),
      ffRms: array[j + 169],
      ffBins: array.subarray(j + 170, j + 298),
      peak,
      key,
    };
  });
}
function gWord(text) {
  return (
    String(text ?? '')
      .replaceAll(' ', '␣')
      .replaceAll('\n', '↵')
      .replaceAll('\t', '⇥') || '∅'
  );
}
function gMount() {
  return (
    '<div id="granite" hidden><div id="g-canvas"><canvas aria-label="Granite layer stack. Pick a layer to see its attention heads and activations."></canvas><div class="g-labels"></div><small class="g-tip" hidden></small></div>' +
    '<div id="g-empty"></div><div class="g-path"><select id="g-call" aria-label="Model call"></select>' +
    '<button data-do="g-stack" class="g-level">40 layers</button><span id="g-depth-label"></span></div>' +
    '<div class="g-footer"><div id="g-current"></div><div id="g-pieces"></div></div></div>'
  );
}
function gAside() {
  return (
    '<div id="g-side" hidden><div class="g-panel"><div class="row"><h2>' +
    icon('layers', 18) +
    'Granite 4.1 3B</h2><small class="g-badge">Metal · FP16</small></div>' +
    '<div id="g-pair"></div></div><div id="g-analysis"><div class="g-panel">' +
    '<div class="row"><strong>Decoder layer</strong><div class="flex">' +
    button('g-step', 'left', 'Previous layer', -1, 'ghost') +
    '<select id="g-layer" aria-label="Decoder layer">' +
    Array.from({ length: 40 }, (_, i) => '<option value="' + i + '">' + pad(i + 1) + ' / 40</option>').join(
      '',
    ) +
    '</select>' +
    button('g-step', 'right', 'Next layer', 1, 'ghost') +
    '</div></div>' +
    '<div id="g-energy"></div><button data-do="g-open" id="g-open" class="outline">Expand layer</button></div>' +
    '<div class="g-panel"><div class="row"><strong>Attention heads</strong><small>8 KV groups × 5</small></div>' +
    '<div id="g-heads">' +
    Array.from(
      { length: 40 },
      (_, i) => '<button data-do="g-head" data-value="' + i + '">' + (i + 1) + '</button>',
    ).join('') +
    '</div>' +
    '<div class="row"><strong id="g-head-name"></strong><small id="g-positions"></small></div>' +
    '<canvas id="g-weights" height="88" aria-label="Selected attention row"></canvas><div id="g-hover-weight"></div><div id="g-ranked"></div></div>' +
    '<div class="g-panel"><div class="row"><strong>Activations</strong><button class="link" data-do="g-export">Layer CSV ' +
    icon('download', 13) +
    '</button></div>' +
    '<div class="lab-switch" id="g-types"><button data-do="g-type" data-value="res">Output</button><button data-do="g-type" data-value="heads">Heads</button><button data-do="g-type" data-value="ff">SwiGLU</button></div>' +
    '<canvas id="g-values" aria-label="Signed activation coordinates"></canvas><div id="g-hover-value"></div>' +
    '<div class="key"><span>Positive</span><span>Negative</span></div></div></div>' +
    '<div id="g-status"></div><div class="g-panel g-change"><button data-do="pair-here" class="outline" id="pair-here">Disable &amp; compare</button></div></div>'
  );
}
function gInitialize() {
  $('#g-call').onchange = (e) => openGranite(+e.target.value);
  $('#g-layer').onchange = (e) => gPick('select', +e.target.value);
  const inspect = (el, fn) => {
    const at = (e) =>
      fn(
        (e.clientX - el.getBoundingClientRect().left) / el.clientWidth,
        (e.clientY - el.getBoundingClientRect().top) / el.clientHeight,
      );
    el.onpointermove = at;
    el.onpointerdown = at;
  };
  inspect($('#g-values'), (x, y) => {
    const v = granite.raw?.[granite.mode];
    if (!v) return;
    const cols = granite.mode === 'ff' ? 128 : 64;
    granite.channel = Math.max(
      0,
      Math.min(v.length - 1, Math.floor(x * cols) + Math.floor((y * v.length) / cols) * cols),
    );
    gCoordinate();
  });
  $('#g-values').onclick = () => {
    if (granite.mode === 'ff' && !liveLab.abort) openCompare(selectedEdit());
  };
  $('#g-values').title = 'In SwiGLU view, click a neuron to compare its effect';
  inspect($('#g-weights'), (x) => {
    if (!granite.raw) return;
    const pos = Math.max(0, Math.min(granite.sample.position, Math.floor(x * (granite.sample.position + 1))));
    const w = granite.raw.weights[granite.head * (granite.sample.position + 1) + pos];
    $('#g-hover-weight').textContent =
      '#' + pos + '  ' + gWord(granite.sample.pieces[pos]) + '  ' + (100 * w).toPrecision(4) + '%';
  });
}
function gCleanup() {
  const g = granite;
  g.ctrl?.abort();
  g.ctrl = null;
  g.world?.dispose();
  g.world = null;
  g.key = null;
  g.pending = null;
  g.sample = null;
  g.raw = null;
  g.events = null;
  g.snapshots.clear();
  document.body.classList.remove('inside-granite');
}
function openGranite(turn = null) {
  if (!usingGranite() || labState.id === 'vision') return;
  const r = runState();
  const changed = liveLab.lens !== 'granite';
  liveLab.lens = 'granite';
  liveHash();
  if (changed) {
    granite.deep = false;
    granite.solo = false;
  }
  if (turn != null) {
    const target = r.events.findLastIndex((e) => e.turn === turn && e.tokens?.[0]?.frame);
    const current = r.events.findLast((e) => e.event === 'turn')?.turn;
    if (turn === current && liveLab.abort) {
      jumpLive(Infinity, true);
      return;
    }
    if (target >= 0) {
      jumpLive(target);
      return;
    }
  }
  paintLive();
}
function tracePick(index) {
  const event = runState().events[index];
  if (event?.event === 'turn' && labState.id !== 'vision') return openGranite(event.turn);
  jumpLive(index);
}
function gPick(kind, i) {
  const g = granite;
  if (kind === 'layer' || kind === 'select') {
    if (kind === 'layer') {
      g.solo = false;
      if (g.mode === 'heads') g.mode = 'res';
    }
    g.layer = Math.min(39, Math.max(0, i));
    if (kind === 'layer') g.deep = true;
  }
  if (kind === 'stack') {
    g.deep = false;
    g.solo = false;
  }
  if (kind === 'coordinate') {
    if (!g.raw) return;
    g.channel = i;
    gCoordinate();
    toast('Head ' + (g.head + 1) + ' · output [' + (i % 64) + '] = ' + g.raw.heads[i].toPrecision(6));
    return;
  }
  if (kind === 'head') {
    g.solo = true;
    g.deep = true;
    g.head = i;
    g.mode = 'heads';
    g.channel = i * 64;
  }
  if (kind === 'metric') {
    if (i !== 'heads') g.solo = false;
    g.mode = i;
    g.channel = 0;
  }
  gRender();
}
function gStepToken(delta) {
  const r = runState();
  let i = r.pos + delta;
  for (; i >= 0 && i < r.events.length; i += delta)
    if (r.events[i].tokens?.[0]?.frame) {
      jumpLive(i);
      return;
    }
  if (delta > 0) jumpLive(Infinity, true);
}
function gDisplay(f, r) {
  const g = granite,
    on = liveLab.lens === 'granite';
  document.body.classList.toggle('inside-granite', on);
  $('#granite').hidden = !on;
  $('#g-side').hidden = !on;
  if (!on) {
    if (g.world) gCleanup();
    return false;
  }
  g.world ??= graniteWorld($('#g-canvas'), gPick);
  const calls = r.events.filter((e) => e.event === 'turn');
  const selected = f.turns.at(-1),
    token = selected?.tokens.at(-1);
  const selector = $('#g-call');
  if (selector.options.length !== calls.length) {
    selector.replaceChildren(...calls.map((e) => new Option('Call ' + e.turn + ' · ' + e.purpose, e.turn)));
  }
  if (selected) selector.value = selected.num;
  if (isPages) $('.g-badge').textContent = (browserLab.cpu ? 'CPU' : 'WebGPU') + ' · FP16';
  $('#g-layer').value = g.layer;
  const message =
    f.error ||
    (!r.events.length
      ? isPages && !liveModelOK()
        ? 'Load Granite to explore all 40 layers in your browser.'
        : 'Press Run to see Granite’s layers as each token arrives.'
      : !selected
        ? 'Select a token'
        : 'Processing call ' + selected.num + '…');
  $('#g-empty').textContent = message;
  $('#g-empty').hidden = !!token?.frame;
  $('#g-analysis').hidden = !token?.frame;
  $('#g-canvas').style.visibility = token?.frame ? 'visible' : 'hidden';
  if (!token?.frame) {
    g.ctrl?.abort();
    g.sample = null;
    g.key = null;
    g.raw = null;
    $('#g-pair').textContent = message;
    $('#g-current').textContent = '';
    $('#g-pieces').replaceChildren();
    $('#g-status').hidden = false;
    $('#g-status').textContent =
      'Each generated token includes 40 layers, 1,600 attention rows and the feed-forward activations.';
    return true;
  }
  const frame = token.frame;
  if (g.sample?.key !== frame.key) {
    const pieces = [...selected.context.pieces, ...selected.tokens.slice(0, -1).map((t) => t.piece)];
    if (pieces.length !== frame.position + 1) throw Error('Invalid Granite context alignment');
    g.sample = { ...frame, turn: token.turn, output: token.piece, pieces, data: unpackGranite(frame.bins) };
  }
  const tokens = [];
  for (let i = 0; i < r.events.length; i++) {
    const e = r.events[i];
    if (e.turn === selected.num && e.tokens?.[0]?.frame) tokens.push({ index: i, piece: e.tokens[0].piece });
  }
  const chips = $('#g-pieces');
  const info = $('#g-current');
  info.textContent = 'Token ' + selected.tokens.length + ' / ' + tokens.length;
  if (
    chips.dataset.first !== String(tokens[0]?.index) ||
    chips.dataset.run !== frame.key.split('-')[0] ||
    chips.children.length > tokens.length
  ) {
    chips.replaceChildren();
    chips.dataset.first = String(tokens[0]?.index);
    chips.dataset.run = frame.key.split('-')[0];
  }
  for (let i = chips.children.length; i < tokens.length; i++) {
    const b = document.createElement('button');
    b.dataset.do = 'trace-jump';
    b.dataset.value = tokens[i].index;
    b.textContent = gWord(tokens[i].piece);
    b.title = 'Generated token ' + (i + 1);
    chips.append(b);
  }
  const chosen = chips.children[selected.tokens.length - 1];
  if (chosen && !chosen.classList.contains('at')) {
    chips.querySelector('.at')?.classList.remove('at');
    chosen.classList.add('at');
    chips.scrollLeft = chosen.offsetLeft - chips.offsetLeft - chips.clientWidth * 0.62;
  }
  gRender();
  return true;
}
function gRender() {
  const g = granite,
    sample = g.sample;
  if (!sample || !g.world || liveLab.lens !== 'granite') return;
  const key = sample.key + '/' + g.layer,
    layer = sample.data[g.layer];
  if (key !== g.key) {
    g.ctrl?.abort();
    g.raw = g.snapshots.get(key) || null;
    g.key = key;
    g.status = '';
    g.pending = g.raw ? null : gRequest(key, sample.position);
  }
  $('#g-depth-label').textContent = g.solo
    ? ' / H' + (g.head + 1)
    : g.deep
      ? ' / Layer ' + (g.layer + 1)
      : '';
  if (isPages) $('.g-badge').textContent = (browserLab.cpu ? 'CPU' : 'WebGPU') + ' · FP16';
  $('#g-layer').value = g.layer;
  $('#g-open').innerHTML = g.solo
    ? icon('back', 14) + 'Layer ' + (g.layer + 1) + ' · All heads'
    : g.deep
      ? icon('back', 14) + 'All layers'
      : 'Expand layer ' + (g.layer + 1) + icon('arrow', 15);
  $('#g-pair').innerHTML =
    '<div class="g-chipline"><code>' +
    esc(gWord(sample.pieces.at(-1))) +
    '</code>' +
    icon('arrow', 15) +
    '<code>' +
    esc(gWord(sample.output)) +
    '</code></div><small>Input #' +
    sample.position +
    ' · Predicted ID ' +
    sample.id +
    '</small>';
  labelCompareHere();
  $('#g-energy').innerHTML =
    '<span>Output RMS <b>' +
    layer.rms.toPrecision(4) +
    '</b></span><span>Gate RMS <b>' +
    layer.ffRms.toPrecision(4) +
    '</b></span>';
  const btns = $('#g-heads').children;
  for (let i = 0; i < 40; i++) {
    const b = btns[i],
      a = layer.peak[i];
    b.style.setProperty('--a', 0.07 + 0.39 * Math.sqrt(a));
    b.setAttribute('aria-pressed', g.head === i);
    b.title =
      'H' +
      (i + 1) +
      ' · ' +
      pct(a) +
      ' on ' +
      gWord(sample.pieces[layer.key[i]]) +
      ' · output RMS ' +
      layer.energy[i].toPrecision(4);
  }
  $('#g-head-name').textContent = 'Head ' + (g.head + 1) + ' · KV ' + (1 + Math.floor(g.head / 5));
  $('#g-positions').textContent = sample.pieces.length + ' positions';
  document
    .querySelectorAll('#g-types button')
    .forEach((b) => b.setAttribute('aria-pressed', g.mode === b.dataset.value));
  $('[data-do=g-export]').disabled = !g.raw;
  $('#g-status').textContent = g.status;
  $('#g-status').hidden = !g.status;
  $('#g-analysis').classList.remove('fetching');
  if (!g.deep || g.raw || g.status)
    g.world.update(sample.data, g.raw, g.layer, g.head, g.deep, g.mode, g.solo, sample);
  if (!g.raw) {
    if (!g.status) {
      $('#g-analysis').classList.add('fetching');
      return;
    }
    $('#g-hover-weight').textContent =
      'Peak ' + pct(layer.peak[g.head]) + ' on ' + gWord(sample.pieces[layer.key[g.head]]);
    $('#g-hover-value').textContent = g.status || 'Loading coordinates…';
    for (const el of [$('#g-weights'), $('#g-values')])
      el.getContext('2d').clearRect(0, 0, el.width, el.height);
    $('#g-ranked').replaceChildren();
    return;
  }
  const n = sample.position + 1,
    w = g.raw.weights.subarray(g.head * n, (g.head + 1) * n);
  const chart = $('#g-weights');
  chart.width = Math.max(600, n);
  const ctx = chart.getContext('2d'),
    max = Math.max(...w) || 1;
  ctx.fillStyle = '#6aecca';
  for (let i = 0; i < n; i++) {
    const size = Math.max(0.9, Math.sqrt(w[i] / max) * chart.height);
    ctx.fillRect(
      Math.min(chart.width - 3, (i * chart.width) / n),
      chart.height - size,
      Math.max(2.4, chart.width / n - 0.5),
      size,
    );
  }
  $('#g-hover-weight').textContent =
    'Peak ' + pct(layer.peak[g.head]) + ' · output RMS ' + layer.energy[g.head].toPrecision(4);
  $('#g-ranked').innerHTML = sorted(w)
    .slice(0, 4)
    .map(
      (i) =>
        '<div><span>#' +
        i +
        '</span><b>' +
        esc(gWord(sample.pieces[i])) +
        '</b><code>' +
        pct(w[i]) +
        '</code></div>',
    )
    .join('');
  const values = g.raw[g.mode],
    map = $('#g-values');
  map.width = g.mode === 'ff' ? 128 : 64;
  map.height = values.length / map.width;
  const mx = map.getContext('2d'),
    pixels = mx.createImageData(map.width, map.height);
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i] ** 2;
  const scale = 135 / (Math.sqrt(sum / values.length) || 1);
  for (let i = 0; i < values.length; i++) {
    const v = values[i],
      j = 4 * i;
    pixels.data[j] = v < 0 ? 165 : 84;
    pixels.data[j + 1] = v < 0 ? 119 : 246;
    pixels.data[j + 2] = v < 0 ? 255 : 206;
    pixels.data[j + 3] = Math.min(255, 15 + Math.abs(v) * scale);
  }
  mx.putImageData(pixels, 0, 0);
  gCoordinate();
}
function gCoordinate() {
  const g = granite,
    v = g.raw?.[g.mode];
  if (!v) return;
  const i = Math.min(g.channel, v.length - 1);
  $('#g-hover-value').textContent =
    '[' + i + '] ' + v[i].toPrecision(6) + ' · ' + v.length.toLocaleString('en-US') + ' values';
  labelCompareHere();
}
async function gRequest(key, pos) {
  const g = granite,
    ctrl = new AbortController();
  g.ctrl = ctrl;
  try {
    const raw = await fetchLayer(key, pos, ctrl.signal);
    if (g.key !== key || g.ctrl !== ctrl) return;
    g.raw = raw;
    g.snapshots.set(key, raw);
    if (g.snapshots.size > 40) g.snapshots.delete(g.snapshots.keys().next().value);
  } catch (e) {
    if (ctrl.signal.aborted || g.ctrl !== ctrl) return;
    g.status = e.message;
  }
  gRender();
}
function gExport() {
  const g = granite;
  if (!g.raw) return;
  const n = g.sample.pieces.length,
    rows = ['tensor,head,index,value'];
  for (const [kind, values] of Object.entries(g.raw)) {
    const width = kind === 'heads' ? 64 : kind === 'weights' ? n : 0;
    values.forEach((v, i) =>
      rows.push([kind, width ? 1 + Math.floor(i / width) : '', width ? i % width : i, v].join(',')),
    );
  }
  const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download =
    'granite-call-' + g.sample.turn + '-pos-' + g.sample.position + '-layer-' + (g.layer + 1) + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
Object.assign(actions, {
  'g-layer': (i) => gPick('layer', i),
  'g-step': (dir) => gPick('select', granite.layer + dir),
  'g-stack': () => gPick('stack'),
  'g-open': () =>
    granite.solo
      ? gPick('layer', granite.layer)
      : granite.deep
        ? gPick('stack')
        : gPick('layer', granite.layer),
  'g-head': (h) => gPick('head', h),
  'g-type': (k) => gPick('metric', k),
  'g-export': gExport,
});

async function fetchLayer(key, pos, signal) {
  if (isPages) return decodeLayer(new Uint16Array(await webLayer(key, signal)), pos);
  const res = await fetch('/api/frame/' + key, {
    headers: { 'X-TokenScope': '1' },
    signal: signal,
    cache: 'no-store',
  });
  if (!res.ok)
    throw Error(
      res.status === 410
        ? 'Full frame expired. The 40-layer overview and head peaks are retained. Rerun to capture fresh coordinates.'
        : 'Unable to load the layer.',
    );
  return decodeLayer(new Uint16Array(await res.arrayBuffer()), pos);
}
function decodeLayer(u, pos) {
  if (u.length !== 13312 + 40 * (pos + 1)) throw Error('Mismatched layer dimensions.');
  const v = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) v[i] = halfTable[u[i]];
  const raw = {
    res: v.subarray(0, 2560),
    heads: v.subarray(2560, 5120),
    ff: v.subarray(5120, 13312),
    weights: v.subarray(13312),
  };
  return raw;
}
