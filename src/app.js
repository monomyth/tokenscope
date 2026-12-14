function unpack(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
}
const model = createModel(/*MODEL*/);
const $ = (s) => document.querySelector(s);
const modal = $('#modal');
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const iconPaths = {
  systems: 'M9 3h6v5H9zM2 16h7v5H2zM15 16h7v5h-7zM12 8v4m-6.5 4v-4h13v4',
  orbit: 'M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M3 8c-5 6 8 14 16 10 8-5-5-16-15-11l3-4M4 7l5 1',
  head: 'M3 4h6v4H3zM3 16h6v4H3zM15 10h6v4h-6zM9 6c5 0 1 6 6 6M9 18c5 0 1-6 6-6',
  chart: 'M3 4v16h18M7 14l4-5 4 3 6-8',
  cube: 'M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5m-9 5v10',
  matrix: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  flask: 'M9 3h6m-5 0v7L4 20q-.4 1 1 1h14q1.4 0 1-1l-6-10V3M8 14h8',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  keyboard:
    'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15h8',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.25',
  mouse: 'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM12 6v4',
  tag: 'M3 4h9l10 10-8 8L3 11zM8 8h.3',
  fit: 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  expand: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  shrink: 'M9 3v6H3m18 0h-6V3M9 21v-6H3m12 6v-6h6',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  edit: 'M4 16 16.5 3.5q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  prev: 'M5 5v14M19 5 9 12l10 7z',
  next: 'M19 5v14M5 5l10 7-10 7z',
  play: 'M7 4.7a.8.8 0 0 1 1.2-.7l12 7.3q.9.7 0 1.4l-12 7.3a.8.8 0 0 1-1.2-.7z',
  pause: 'M6 5h4v14H6zM15 5h4v14h-4z',
  scan: 'M3 9V5q0-2 2-2h4m6 0h4q2 0 2 2v4M3 15v4q0 2 2 2h4m6 0h4q2 0 2-2v-4M8 8h8m-4 0v8m-2 0h4',
  tune: 'M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  diagonal: 'M5 19 19 5M6 5h13v13',
  layers: 'M2 7l10-5 10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'M4 13l5 5L20 6',
  spark: 'M3 12h4l3-9 4 18 3-9h4',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  undo: 'M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12h-2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  step: 'M3 18h6v-6h6V6h6',
  write: 'M3 5h13M3 11h10M3 17h7m5 0 3 3 4-6',
};
function icon(name, n = 17) {
  const fill = ['play', 'pause', 'prev', 'next'].includes(name);
  return (
    '<svg width="' +
    n +
    '" height="' +
    n +
    '" viewBox="0 0 24 24" aria-hidden="true" fill="' +
    (fill ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="' +
    (fill ? 1.6 : 1.75) +
    '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    iconPaths[name] +
    '"/></svg>'
  );
}
document.querySelectorAll('[data-icon]').forEach((el) => (el.outerHTML = icon(el.dataset.icon)));
const examples = [
  'One day, Lily saw her',
  'Once upon a time, there was a',
  'Lily loved to play',
  'The little girl was very',
  'One day, Timmy and Lily',
];
const colors = ['#58efc9', '#44d5f6', '#5da8ff', '#9482ff', '#c080ff', '#f08bdd', '#ffbc63'];
const stages = ['Embedding', 'Layer 1', 'Layer 2', 'Layer 3', 'Layer 4', 'Layer 5', 'Prediction'];
const ops = ['Input', 'Q · K · V', '8 heads', 'First add', 'Gate + up', 'SwiGLU', 'Output'];
const opKeys = ['input', 'q', 'mix', 'mid', 'gate', 'active', 'output'];
const opText = [
  'The layer receives 64 numbers from the previous step. It keeps a copy to add back in later.',
  'After normalization, the model builds queries, keys and values. It rotates each query and key to encode position.',
  'Eight heads mix information from this token and earlier ones. Each head supplies eight numbers.',
  'A projection combines the eight heads. Adding it to the input keeps the original signal available.',
  'Two projections expand the normalized vector to 172 numbers each. One acts as a gate for the other.',
  'The gate passes through a smooth activation called SiLU. Multiplying by the second projection filters the 172 features.',
  'The model projects the 172 features back to 64, then adds them to the first sum. This completes the layer.',
];
const state = {
  view: 'model',
  lens: 'flow',
  stage: 0,
  open: false,
  op: 0,
  pos: 0,
  head: 0,
  layer: 0,
  temperature: 1,
  muted: new Set(),
  speed: 1,
  playing: false,
  follow: false,
  step: 'Stage',
  focus: false,
  tokens: [],
  original: 0,
  history: [],
  baseline: [],
  probs: [],
  best: [],
  coords: 0,
};
const s = state;
const current = () => s.history[s.pos];
const block = () => current().layers[s.layer];
const sorted = (p) => Array.from(p.keys()).sort((a, b) => p[b] - p[a]);
const pct = (p) => (p > 0 && p < 0.0005 ? '<0.1%' : (100 * p).toFixed(1) + '%');
const fixed = (x) => (x < 0 ? '−' : '') + Math.abs(x).toFixed(4);
const pad = (n) => String(n).padStart(2, '0');
function piece(id) {
  if (id < 3) return ['UNK', 'BOS', 'EOS'][id];
  const p = model.pieces[id];
  if (id < 259) return '0x' + (id - 3).toString(16).toUpperCase().padStart(2, '0');
  return p === ' ' ? '␣' : p.trimStart() || '␣';
}
const word = (id) => esc(piece(id));
const token = () => s.tokens[s.pos];
const label = (id) =>
  id === 1
    ? 'Start of sequence'
    : id === 2
      ? 'End of sequence'
      : id === 0
        ? 'Unknown'
        : model.pieces[id].replaceAll(' ', '␣');
function button(action, symbol, title, value = '', cls = 'square', disabled = false) {
  return (
    '<button class="' +
    cls +
    '" data-do="' +
    action +
    '" data-value="' +
    value +
    '" title="' +
    esc(title) +
    '" aria-label="' +
    esc(title) +
    '" ' +
    (disabled ? 'disabled' : '') +
    '>' +
    icon(symbol) +
    '</button>'
  );
}
function select(id, options, selected, title) {
  return (
    '<label class="select">' +
    esc(options.find((o) => o[0] === selected)?.[1]) +
    icon('down', 13) +
    '<select id="' +
    id +
    '" aria-label="' +
    title +
    '">' +
    options
      .map(
        ([v, k]) =>
          '<option value="' + v + '" ' + (v === selected ? 'selected' : '') + '>' + esc(k) + '</option>',
      )
      .join('') +
    '</select></label>'
  );
}
let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.hidden = false;
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3100);
}
function compute() {
  s.baseline = model.run(s.tokens);
  s.history = s.muted.size ? model.run(s.tokens, s.muted, s.baseline) : s.baseline;
}
function loadPrompt(text) {
  const tokens = model.encode(text);
  if (tokens.length > model.context) return false;
  s.tokens = tokens;
  s.original = tokens.length;
  s.pos = tokens.length - 1;
  s.stage = s.op = 0;
  s.open = false;
  compute();
  return true;
}
let predictionInput, predictionTemp;
function predict() {
  if (predictionInput === current() && predictionTemp === s.temperature) return;
  predictionInput = current();
  predictionTemp = s.temperature;
  s.probs = model.softmax(current().logits, s.temperature);
  s.baseProbs = s.muted.size ? model.softmax(s.baseline[s.pos].logits, s.temperature) : s.probs;
  s.best = sorted(current().logits);
}
function append(id) {
  if (s.pos + 1 >= model.context) {
    stop();
    toast('All 512 positions are full. Edit the prompt to continue.');
    return;
  }
  if (id < 3) {
    stop();
    toast('The model predicted a sequence boundary. Try another token or a new prompt.');
    return;
  }
  if (s.pos < s.tokens.length - 1) s.branch = { tokens: s.tokens.slice(), pos: s.pos, original: s.original };
  s.pos++;
  s.original = Math.min(s.original, s.pos);
  s.tokens.length = s.history.length = s.baseline.length = s.pos;
  s.tokens.push(id);
  s.baseline.push(model.step(s.baseline, id));
  if (s.muted.size) s.history.push(model.step(s.history, id, s.muted, s.baseline));
  s.open = false;
  s.stage = s.op = 0;
  syncView();
  render();
}
function undo() {
  if (s.branch && s.tokens.length <= s.branch.pos + 2) {
    const saved = s.branch;
    s.branch = null;
    s.tokens = saved.tokens;
    s.pos = saved.pos;
    s.original = saved.original;
    compute();
  } else if (s.tokens.length > s.original) {
    s.tokens.pop();
    s.history.length = s.baseline.length = s.tokens.length;
    s.pos = s.tokens.length - 1;
  }
  render();
}
function stageVectors() {
  const t = current();
  return s.open
    ? opKeys.map((k) => block()[k])
    : [t.layers[0].input, ...t.layers.map((l) => l.output), t.final];
}
function stageIndex() {
  return s.open ? s.op : s.stage;
}
function stageName() {
  return (s.open ? ops : stages)[stageIndex()];
}
function currentVector() {
  return stageVectors()[stageIndex()];
}
function stageCopy() {
  if (s.lens === 'weights')
    return 'Each panel shows learned weights for one projection. Hover for an exact value or select a row to see its calculation.';
  if (s.lens === 'heads') return analysisCopyForHead();
  if (s.open) return opText[s.op];
  if (!s.stage)
    return (
      'Each token starts as a list of 64 learned numbers. This is the starting point for “' +
      word(token()) +
      '”.'
    );
  if (s.stage === 6)
    return 'The final vector gets rescaled and scored against all 512 tokens. Softmax turns those scores into probabilities.';
  const w = block().attention[s.head],
    j = w.indexOf(Math.max(...w));
  const disabled = s.muted.has(s.layer * 8 + s.head);
  return (
    'Head ' +
    (s.head + 1) +
    ' puts <b>' +
    pct(w[j]) +
    '</b> of its attention on “' +
    word(s.tokens[j]) +
    '”' +
    (j === s.pos ? ' (itself)' : '') +
    '. ' +
    (disabled ? 'Its contribution is muted.' : 'The layer then updates all 64 numbers.')
  );
}
const scene = createScene($('#world'), $('#labels'), $('#hint'), {
  fold: () => leave(),
  zoom: (z) => ($('#zoom').textContent = Math.round(100 * z) + '%'),
  pick: (i) => {
    stop();
    chooseNode(i);
  },
});
let probeToken, probeT, probes;
function renderScene() {
  const names = s.open ? ops : [...stages.slice(0, 6), 'Readout'];
  const b = block();
  if (probeToken !== current() || probeT !== s.temperature) {
    probeToken = current();
    probeT = s.temperature;
    probes = [
      '',
      ...current().layers.map((l, i) => {
        const p = i === 4 ? s.probs : model.softmax(model.classify(l.output).logits, s.temperature);
        const j = p.indexOf(Math.max(...p));
        return piece(j) + ' ' + (p[j] > 0.9995 ? '>99.9%' : pct(p[j]));
      }),
    ];
  }
  document
    .querySelectorAll('[data-do=lens]')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.value === s.lens));
  scene.set({
    token: current(),
    head: s.head,
    layer: s.layer,
    muted: s.muted,
    lens: s.lens,
    temperature: s.temperature,
    probes,
    pick: (i) => {
      stop();
      chooseNode(i);
    },
    headPick: (i) => {
      stop();
      chooseHead(i);
    },
    neighbor: (n) => {
      stop();
      goLayer(n);
    },
    vectors: stageVectors(),
    index: stageIndex(),
    open: s.open,
    colors,
    names,
    playing: s.playing,
    duration: 1200 / s.speed,
    sections: s.open
      ? [
          [b.input],
          [b.q, b.k, b.v],
          Array.from({ length: 8 }, (_, i) => b.mix.subarray(i * 8, i * 8 + 8)),
          [b.mid],
          [b.gate, b.up],
          [b.active],
          [b.output],
        ]
      : [],
    off: Array.from({ length: 8 }, (_, i) => s.muted.has(8 * s.layer + i)),
    short: s.open
      ? ['In', 'QKV', 'Heads', 'Add', 'Gate', 'Act', 'Out']
      : ['Emb', 'L1', 'L2', 'L3', 'L4', 'L5', 'Out'],
    ends: s.open ? ['in', 'out'] : [piece(token()), piece(s.best[0])],
    tips: names.map(
      (n, i) =>
        n +
        ' · ' +
        (s.open
          ? [
              '64 input values',
              'Queries, keys, values',
              '8 heads × 8 values',
              'Input + projected attention',
              'Two sets of 172 features',
              '172 gated features',
              'Residual + projected features',
            ][i]
          : i === 0
            ? 'Look up token ' + token()
            : i === 6
              ? 'Score 512 tokens'
              : 'Open layer · 8 heads'),
    ),
  });
  const selectLayer = select(
    'scene-layer',
    stages.slice(1, 6).map((n, i) => [i + 1, n]),
    s.layer + 1,
    'Inspect layer',
  );
  $('#scope').innerHTML = s.open
    ? '<button data-do="fold">' + icon('back', 15) + 'All layers</button>' + selectLayer
    : s.lens === 'heads'
      ? selectLayer +
        select(
          'scene-head',
          Array.from({ length: 8 }, (_, i) => [i, 'Head ' + (i + 1)]),
          s.head,
          'Inspect head',
        ) +
        '<button data-do="mute" data-value="' +
        (s.layer * 8 + s.head) +
        '">' +
        (s.muted.has(s.layer * 8 + s.head) ? 'Restore' : 'Mute') +
        ' head</button>'
      : s.lens === 'weights'
        ? selectLayer + '<small>Positive</small><small>Negative</small>'
        : '';
  const caption = $('#scene-caption');
  caption.hidden = s.open || s.lens === 'flow';
  caption.textContent =
    s.lens === 'heads'
      ? 'Lines show attention before muting · ' + (s.pos > 7 ? 'Top 8 positions' : 'All positions')
      : 'Select a matrix to multiply a row';
}
let promptKey;
function renderPrompt() {
  const key = [s.tokens.join(), s.pos, s.muted.size, s.original, !!s.branch].join('|');
  if (key === promptKey) return;
  promptKey = key;
  const html = s.tokens
    .map((id, i) => {
      if (i === 0 && s.tokens.length > 1) return '';
      return (
        '<button data-do="token" data-value="' +
        i +
        '" class="chip ' +
        (i === s.pos ? 'chosen ' : '') +
        (i > s.pos ? 'later ' : '') +
        (i >= s.original ? 'generated' : '') +
        '" aria-pressed="' +
        (i === s.pos) +
        '" title="' +
        esc(label(id)) +
        ' · ID ' +
        id +
        ' · Position ' +
        i +
        '">' +
        word(id) +
        '</button>'
      );
    })
    .join('');
  $('#prompt').innerHTML =
    '<div class="prompt-heading"><span class="eyebrow">Input prompt</span><span class="divider"></span>' +
    '<button class="examples" data-do="examples">Examples ' +
    icon('down', 13) +
    '</button>' +
    (s.muted.size
      ? '<button class="badge" data-do="view" data-value="lab">' + s.muted.size + ' muted</button>'
      : '') +
    '</div>' +
    '<div class="chip-row"><div class="chips">' +
    html +
    '</div><div class="edit-buttons">' +
    button('edit', 'edit', 'Edit prompt (E)') +
    (s.tokens.length > s.original || s.branch ? button('undo', 'undo', 'Undo generation') : '') +
    '</div></div>';
  const row = $('.chips'),
    active = $('.chip.chosen');
  if (active) row.scrollLeft = active.offsetLeft - row.offsetLeft - row.clientWidth * 0.64;
}
function renderTransport() {
  const idx = stageIndex();
  if (s.lens !== 'flow') {
    $('#transport').innerHTML =
      '<div class="lens-footer"><button class="link" data-do="lens" data-value="flow">' +
      icon('back', 15) +
      'Model</button>' +
      Array.from(
        { length: 5 },
        (_, i) =>
          '<button data-do="go-layer" data-value="' +
          (i + 1) +
          '" aria-pressed="' +
          (s.layer === i) +
          '">Layer ' +
          (i + 1) +
          '</button>',
      ).join('') +
      '</div>';
    return;
  }
  const names = s.open ? ops : stages;
  $('#transport').innerHTML =
    '<div class="transport-top"><div class="player">' +
    button('restart', 'reset', 'Replay from the beginning', '', 'ghost') +
    button('move', 'prev', 'Previous step (←)', -1, 'ghost') +
    button(
      'play',
      s.playing ? 'pause' : 'play',
      s.playing ? 'Pause (Space)' : 'Play forward pass (Space)',
      '',
      'primary play',
    ) +
    button('move', 'next', 'Next step (→)', 1, 'ghost') +
    '<span class="divider"></span>' +
    select(
      'speed',
      [0.25, 0.5, 1, 1.5, 2, 4].map((v) => [v, v + '×']),
      s.speed,
      'Playback speed',
    ) +
    '<button class="follow" data-do="follow" aria-pressed="' +
    s.follow +
    '" title="Follow the selected stage">' +
    icon('fit', 15) +
    '<span>Follow</span></button></div>' +
    '<div class="stepper"><span>Step by</span>' +
    select(
      'step-size',
      ['Stage', 'Token'].map((v) => [v, v]),
      s.step,
      'Step size',
    ) +
    '</div></div>' +
    '<div class="timeline" style="--pos:' +
    (idx / 6) * 100 +
    '%"><div class="rail"></div>' +
    names
      .map(
        (n, i) =>
          '<button class="' +
          (i === idx ? 'at' : i < idx ? 'past' : '') +
          '" data-do="stage" data-value="' +
          i +
          '" ' +
          (idx === i ? 'aria-current="step"' : '') +
          '><i></i><span data-short="' +
          (s.open
            ? ['In', 'QKV', 'Heads', 'Add', 'Gate', 'Act', 'Out'][i]
            : ['Embed', 'L1', 'L2', 'L3', 'L4', 'L5', 'Predict'][i]) +
          '">' +
          n +
          '</span></button>',
      )
      .join('') +
    '</div>';
}
function bars(vec) {
  const max = Math.max(...vec.map(Math.abs)) || 1;
  return (
    '<button class="vector" data-do="values" aria-label="Inspect all ' +
    vec.length +
    ' activation values">' +
    Array.from(
      vec,
      (x, i) =>
        '<i class="' +
        (x < 0 ? 'neg' : 'pos') +
        '" style="height:' +
        Math.max(1, (Math.abs(x) * 49) / max) +
        '%" title="[' +
        i +
        '] ' +
        fixed(x) +
        '"></i>',
    ).join('') +
    '</button>'
  );
}
function renderInspector() {
  const vec = currentVector();
  const context =
    s.view === 'model'
      ? s.lens === 'heads'
        ? 'Head ' + (s.head + 1)
        : s.lens === 'weights'
          ? 'Weight matrices'
          : ''
      : s.view === 'attention'
        ? 'Reading head ' + (s.head + 1)
        : 'Testing changes';
  const add = s.pos < s.tokens.length - 1 ? 'Branch with' : 'Append';
  const id = s.best[0];
  const idx = stageIndex();
  const muted = s.muted.size;
  $('#inspector').innerHTML =
    '<div class="panel-head"><h2>' +
    icon('scan', 19) +
    'Token inspector</h2><span class="live" title="Inference runs offline on this device"><i></i>Live</span></div>' +
    '<section class="token-info"><div class="token-main"><strong class="' +
    (piece(token()).length > 4 ? 'long' : '') +
    '">' +
    word(token()) +
    '</strong><code>ID ' +
    token() +
    '</code></div>' +
    '<div class="token-move">' +
    button('position', 'left', 'Previous token', -1, 'ghost', s.pos === 0) +
    '<span>' +
    s.pos +
    ' / ' +
    (s.tokens.length - 1) +
    '</span>' +
    button('position', 'right', 'Next token', 1, 'ghost', s.pos === s.tokens.length - 1) +
    '</div></section>' +
    '<section class="signal"><div class="row"><h3>' +
    (context || stageName()) +
    '</h3>' +
    (s.view === 'model' && s.lens === 'flow'
      ? '<span class="counter">Step ' + (idx + 1) + ' / 7</span>'
      : '<span class="counter">Layer ' + (s.layer + 1) + '</span>') +
    '</div>' +
    '<p>' +
    (s.view === 'model' ? stageCopy() : analysisCopy()) +
    '</p>' +
    '<div class="row vector-heading"><span>' +
    (s.view !== 'model' || s.lens !== 'flow'
      ? 'Layer output'
      : s.open
        ? [
            'Input vector',
            'Query after rotation',
            'Head outputs',
            'Residual sum',
            'Gate vector',
            'Gated features',
            'Layer output',
          ][s.op]
        : 'Token vector') +
    '</span>' +
    '<button class="link" data-do="values">' +
    vec.length +
    ' values ' +
    icon('diagonal', 14) +
    '</button></div>' +
    bars(vec) +
    '<div class="key"><span>Positive</span><span>Negative</span></div>' +
    (s.stage > 0 && s.stage < 6 && !s.open && s.view === 'model'
      ? '<button class="more link" data-do="unfold">' +
        icon('layers', 15) +
        'Explore layer ' +
        s.stage +
        icon('right', 14) +
        '</button>'
      : '') +
    (s.open || s.stage === 6
      ? '<button class="more link" data-do="math">' +
        icon('spark', 15) +
        'See the math ' +
        icon('right', 14) +
        '</button>'
      : '') +
    '</section>' +
    '<section class="predictions"><div class="row"><h3>Next token</h3><div class="flex"><button class="temp trace" data-do="trace" title="Track a candidate across layers">' +
    icon('chart', 15) +
    'Trace</button><button class="temp" title="Adjust temperature" data-do="temperature">' +
    icon('tune', 15) +
    'T ' +
    s.temperature.toFixed(1) +
    '</button></div></div>' +
    '<div class="rankings">' +
    s.best
      .slice(0, 5)
      .map((n, i) => {
        const delta = s.probs[n] - s.baseProbs[n];
        return (
          '<button data-do="append" data-value="' +
          n +
          '" title="' +
          add +
          ' ' +
          esc(label(n)) +
          ' · ' +
          (s.probs[n] * 100).toFixed(3) +
          '%"><span>' +
          word(n) +
          '</span>' +
          '<span class="bar"><i style="width:' +
          s.probs[n] * 100 +
          '%"></i></span><span>' +
          pct(s.probs[n]) +
          '</span>' +
          (muted
            ? '<span class="delta ' + (delta >= 0 ? 'gain' : 'loss') + '">' + change(delta) + '</span>'
            : '') +
          '</button>'
        );
      })
      .join('') +
    '</div>' +
    '<button class="append" data-do="append" data-value="' +
    id +
    '" ' +
    (s.pos === 511 ? 'disabled' : '') +
    '>' +
    icon('plus', 17) +
    add +
    ' “' +
    word(id) +
    '”</button></section>';
}
function render() {
  predict();
  if (s.view !== 'lab' && scan.busy) haltScan();
  document
    .querySelectorAll('nav button')
    .forEach((b) =>
      b.setAttribute(
        'aria-pressed',
        b.dataset.value === (s.view === 'systems' && lessonOnly ? 'lessons' : s.view),
      ),
    );
  $('#network').hidden = s.view === 'systems';
  $('#systems').hidden = s.view !== 'systems';
  if (s.view === 'systems') {
    renderSystems();
    return;
  }
  $('#model-view').hidden = s.view !== 'model';
  $('#transport').hidden = s.view !== 'model';
  $('#analysis').hidden = s.view === 'model';
  renderPrompt();
  if (s.view === 'model') {
    renderScene();
    renderTransport();
  } else renderAnalysis();
  renderInspector();
}
