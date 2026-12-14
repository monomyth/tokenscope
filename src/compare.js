// Independent sessions share a task specification, never model state or tools.
// Array indices are zero-based. Layer/head labels are one-based, and neuron
// labels match the zero-based SwiGLU coordinates in the single-run inspector.
let compareUI = null;
const pairModes = {
  route: 'Decisions',
  layers: 'Layers',
  block: 'Inside layer',
  head: 'Head',
  unit: 'Neurons',
};
function pairState() {
  const agent = labState.id === 'agents';
  return (runState().pair ??= {
    draft: agent ? [{ kind: 'layer', layer: 30 }] : [],
    layer: agent ? 30 : granite.layer,
    head: granite.head,
    unit: 0,
    mode: 'route',
    call: 0,
    index: 0,
    follow: true,
    records: null,
    spec: null,
  });
}
function editName(e) {
  const name = 'L' + (e.layer + 1);
  return e.kind === 'layer'
    ? 'Layer ' + (e.layer + 1)
    : name + (e.kind === 'head' ? ' · H' + (e.index + 1) : ' · N' + e.index);
}
function selectedEdit() {
  if (granite.mode === 'ff')
    return { kind: 'neuron', layer: granite.layer, index: Math.min(8191, granite.channel) };
  if (granite.solo || granite.mode === 'heads')
    return { kind: 'head', layer: granite.layer, index: granite.head };
  return { kind: 'layer', layer: granite.layer };
}
function labelCompareHere() {
  const button = $('#pair-here');
  if (button) button.textContent = 'Disable ' + editName(selectedEdit()) + ' & compare';
}
function openCompare(edited) {
  if (liveLab.abort) return toast('Stop the current run or let it finish before starting a pair.');
  stopReplay();
  const p = pairState();
  if (edited) {
    p.draft = [edited];
    p.layer = edited.layer;
    if (edited.kind === 'head') p.head = edited.index;
    if (edited.kind === 'neuron') p.unit = edited.index;
    p.mode = edited.kind === 'neuron' ? 'unit' : edited.kind === 'layer' ? 'layers' : 'head';
  }
  liveLab.lens = 'compare';
  liveHash();
  paintLive();
}
function compareInfo() {
  dialog(
    'Compare Granite runs',
    '<p>Run pair starts two fresh, greedy runs in sequence. A uses the unmodified model. B uses the same prompt, tools, stock and call budget, with your switches applied before the prompt is processed. Inventory and attention caches reset between runs.</p>' +
      '<h3>What is disabled?</h3><p>Each head supplies 64 values. Its switch sets those values to zero before the output projection. A neuron is one of 8,192 gated feed-forward values, indexed from 0. Its switch sets that coordinate to zero before the down projection. Disabling a whole layer removes both updates, so its input passes through unchanged.</p>' +
      '<p>Granite still computes attention probabilities for muted heads. Those probabilities are visible before muting. The measured output shows the effect of the mask. Red marks disabled components in B. The weights on disk never change.</p>' +
      '<h3>Reading the differences</h3><p>Choose a call or click a 3D stack. Both sides use the same camera and scale. Tokens align by call number and generated step. After a split the contexts can differ. A blank means there is no corresponding token. Tool comparisons include names, arguments, turn order and results. The host reports the actual inventory even if the model claims otherwise.</p>' +
      '<p>The bars compare RMS magnitudes in 128 groups of 20 residual coordinates per layer. The inspector compares individual FP16 values. Peak shift jumps to the largest probability change among identical chosen tokens with an identical prefix. The unit pp means percentage points. Full frames can expire from the rolling cache. Save pair exports the run summaries and edits.</p>',
  );
}
function compareSpec() {
  const r = runState();
  return {
    topic: labState.id,
    prompt: r.prompt,
    stock: r.stock,
    budget: r.budget,
    capture: true,
    edits: pairState().draft.map((e) => ({ ...e })),
  };
}
function sameEdit(a, b) {
  return a.kind === b.kind && a.layer === b.layer && a.index === b.index;
}
function toggleEdit(kind, index) {
  if (liveLab.abort) return;
  const p = pairState(),
    layer = p.layer;
  const e = kind === 'layer' ? { kind, layer } : { kind, layer, index };
  const match = p.draft.findIndex((q) => sameEdit(q, e));
  if (match >= 0) p.draft.splice(match, 1);
  else if (p.draft.length >= 12288) toast('The intervention list is full.');
  else p.draft.push(e);
  paintCompare();
}
function cancelPair() {
  const ui = compareUI;
  if (!ui?.control) return;
  ui.control.abort();
  const side = ui.p.records[ui.busy];
  if (side && !side.frame.done) {
    side.events.push({ event: 'cancelled', ms: side.frame.ms });
    refreshFrame(side);
  }
  ui.control = null;
  liveLab.abort = null;
  ui.busy = -1;
  updateRunButton();
  paintCompare();
}
function dropCompare() {
  const ui = compareUI;
  if (!ui) return;
  if (ui.control) cancelPair();
  clearInterval(ui.timer);
  cancelAnimationFrame(ui.draw);
  ui.inputs?.abort();
  ui.fetch?.abort();
  ui.worlds.forEach((world) => world.dispose());
  $('#export-run').innerHTML = icon('download', 15) + 'Save trace';
  $('#duo')?.remove();
  $('#edits')?.remove();
  document.body.classList.remove('in-compare');
  compareUI = null;
  const title = $('#live-run');
  if (title) updateRunButton();
}
function refreshFrame(record) {
  record.pos = record.events.length - 1;
  record.frame = readTrace(record);
  record.calls = record.frame.turns.flatMap((t) => t.calls.map((c) => ({ ...c, num: t.num })));
  record.answer = record.frame.turns
    .filter((t) => t.text.trim())
    .map((t) => t.text)
    .join('\n\n');
}
function newRecord() {
  const record = { events: [], run: performance.now(), pos: -1 };
  refreshFrame(record);
  return record;
}
function changeAt(a, b, same) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (!a[i] || !b[i] || !same(a[i], b[i])) return i;
  return -1;
}
function callIdentity(c) {
  return JSON.stringify([c.num, c.name, c.args, c.phase, c.result]);
}
// Compare the probability of the same output token under exactly the same
// conditioning sequence. After a split, later steps in that call are no
// longer directly comparable. A fresh independent call can match again.
function peakShift(records) {
  const [a, b] = records.map((r) => r.frame.turns);
  let best = null;
  for (let call = 0; call < Math.min(a.length, b.length); call++) {
    const x = a[call],
      y = b[call],
      ids = x.context?.ids;
    if (!ids || ids.length !== y.context?.ids.length || !ids.every((v, i) => v === y.context.ids[i]))
      continue;
    for (let index = 0; index < Math.min(x.tokens.length, y.tokens.length); index++) {
      const t = x.tokens[index],
        u = y.tokens[index];
      if (t.frame.id !== u.frame.id) break;
      const delta = 100 * (Math.exp(u.lp) - Math.exp(t.lp));
      if (delta !== 0 && (!best || Math.abs(delta) > Math.abs(best.delta))) best = { call, index, delta };
    }
  }
  return best;
}
function shiftLabel(delta) {
  return (
    (delta > 0 ? '+' : '') +
    (Math.abs(delta) < 0.001 ? delta.toExponential(2) : Number(delta.toPrecision(4))) +
    ' pp'
  );
}

function firstDifference(records) {
  const [a, b] = records.map((r) => r.frame.turns);
  let token = null;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i]?.tokens || [],
      y = b[i]?.tokens || [];
    const j = changeAt(x, y, (m, n) => m.frame.id === n.frame.id);
    if (j !== -1) {
      token = { call: i, index: j };
      break;
    }
  }
  return {
    token,
    action: changeAt(records[0].calls, records[1].calls, (c, d) => callIdentity(c) === callIdentity(d)),
  };
}
function queuePair(ui) {
  if (ui.draw || ui !== compareUI) return;
  ui.draw = requestAnimationFrame(() => {
    ui.draw = 0;
    if (ui !== compareUI) return;
    if (ui.busy >= 0) refreshFrame(ui.p.records[ui.busy]);
    paintCompare();
  });
}
async function runPair() {
  const ui = compareUI;
  if (!ui || liveLab.abort) return;
  const p = ui.p;
  clearInterval(ui.timer);
  ui.timer = null;
  p.spec = compareSpec();
  p.records = [newRecord(), newRecord()];
  p.follow = true;
  p.index = 0;
  p.call = 0;
  const controller = (ui.control = liveLab.abort = new AbortController());
  updateRunButton();
  try {
    for (let side = 0; side < 2; side++) {
      const record = p.records[side],
        start = performance.now();
      ui.busy = side;
      paintCompare();
      const body = { ...p.spec, edits: side ? p.spec.edits : [] };
      try {
        await streamRun(body, controller, (line) => {
          if ((typeof line === 'string' && !line.trim()) || controller.signal.aborted) return;
          const e = typeof line === 'string' ? JSON.parse(line) : line;
          record.events.push(e);
          queuePair(ui);
          return e.event;
        });
      } catch (e) {
        if (controller.signal.aborted) return;
        record.events.push({ event: 'error', message: e.message, ms: Math.round(performance.now() - start) });
      }
      if (controller.signal.aborted) return;
      refreshFrame(record);
      if (record.frame.error && side === 0) break;
    }
  } finally {
    if (ui.control === controller) {
      ui.control = null;
      liveLab.abort = null;
      ui.busy = -1;
      const diff = firstDifference(p.records);
      const target = diff.token || peakShift(p.records);
      if (p.follow) {
        p.call = target?.call ?? 0;
        p.index = target?.index ?? 0;
      }
      p.follow = false;
      updateRunButton();
      paintCompare();
    }
  }
}
function panelMarkup(i) {
  return (
    '<article class="side-panel side-' +
    i +
    '">' +
    '<div class="side-title"><b>' +
    (i ? 'B' : 'A') +
    '</b><strong>' +
    (i ? 'Edited' : 'Baseline') +
    '</strong><span class="side-status"></span>' +
    button('pair-details', 'expand', 'Full output and tool log', i, 'ghost') +
    '</div>' +
    '<div class="duo-scene"><canvas aria-label="' +
    (i ? 'Edited' : 'Baseline') +
    ' 3D diagram"></canvas><div class="trace-labels"></div><div class="g-labels"></div><small hidden class="g-tip"></small><div class="pane-empty" hidden></div></div>' +
    '<div class="side-value"></div><div class="side-text"></div></article>'
  );
}
function mountCompare() {
  document.body.classList.add('in-compare');
  $('#granite').hidden = $('#g-side').hidden = true;
  const p = pairState(),
    ui = (compareUI = { p, busy: -1, worlds: [], cache: new Map(), raw: [null, null], mode: null });
  $('.trace-stage').insertAdjacentHTML(
    'beforeend',
    '<div id="duo"><div class="pair-top"><button data-do="trace-view" data-value="route" class="pair-back link">' +
      icon('back', 14) +
      '<span>Single run</span></button><div class="lab-switch">' +
      Object.entries(pairModes)
        .map(([k, v]) => '<button data-do="pair-mode" data-value="' + k + '">' + v + '</button>')
        .join('') +
      '</div><span class="sync-label">' +
      icon('fit', 14) +
      'Linked cameras</span></div>' +
      '<div class="duo-grid">' +
      panelMarkup(0) +
      panelMarkup(1) +
      '</div>' +
      '<div id="pair-summary"></div><div id="pair-seek"><div class="row"><label>Call <select id="pair-call"></select></label>' +
      button('pair-step', 'prev', 'Previous token', -1, 'ghost') +
      button('pair-play', 'play', 'Replay aligned tokens', '', 'ghost') +
      button('pair-step', 'next', 'Next token', 1, 'ghost') +
      '<input aria-label="Token within call" type="range" id="pair-index" min="0" max="0" value="0"><code id="pair-count"></code></div>' +
      '<div id="pair-bars"></div><div id="pair-note"></div></div></div>',
  );
  $('.live-notes').insertAdjacentHTML(
    'afterbegin',
    '<div id="edits"><div class="row"><h2>' +
      icon('tune', 18) +
      'Edit run B</h2><button data-do="pair-clear" class="link">Restore all</button></div>' +
      '<div id="edit-notice"></div><div id="edit-chips"></div>' +
      '<div class="edit-block"><div class="row"><label for="edit-layer">Decoder layer</label><div class="flex">' +
      button('pair-layer-step', 'left', 'Previous layer', -1, 'ghost') +
      '<select id="edit-layer">' +
      Array.from({ length: 40 }, (_, i) => '<option value="' + i + '">' + pad(i + 1) + ' / 40</option>').join(
        '',
      ) +
      '</select>' +
      button('pair-layer-step', 'right', 'Next layer', 1, 'ghost') +
      '</div></div><button id="edit-bypass" data-do="pair-bypass"></button></div>' +
      '<div class="edit-block"><div class="row"><strong>Attention heads</strong><small>Click to toggle</small></div>' +
      '<div id="edit-heads">' +
      Array.from(
        { length: 40 },
        (_, i) => '<button data-do="pair-head" data-value="' + i + '">' + (i + 1) + '</button>',
      ).join('') +
      '</div>' +
      '<div class="row"><span id="head-stat"></span><button class="link" data-do="pair-mode" data-value="head">Inspect ' +
      icon('diagonal', 13) +
      '</button></div></div>' +
      '<div class="edit-block"><div class="row"><strong>SwiGLU neurons</strong><small>0–8191</small></div>' +
      '<div class="row" id="unit-control"><input type="number" min="0" max="8191" step="1" required aria-label="Neuron index" id="pair-unit" value="' +
      p.unit +
      '"><button data-do="pair-unit-toggle"></button></div>' +
      '<div class="map-pair"><canvas id="unit-map" width="128" height="64" aria-label="Select a baseline neuron"></canvas><i></i></div>' +
      '<div class="row"><span id="unit-stat"></span><button data-do="pair-peak" class="link">Select peak</button></div><div id="unit-delta"></div></div>' +
      '<div class="edit-block" id="presets"><strong>Try a single change</strong><div><button data-do="pair-example" data-value="30">Layer 31 off</button><button data-do="pair-example" data-value="26">Layer 27 off</button></div>' +
      '<p>Each run gets a fresh context and tool state. Only B receives the edits. Layer edits override individual switches.</p></div></div>',
  );
  ui.panels = Array.from(document.querySelectorAll('.side-panel'));
  ui.panels.forEach((el) => {
    el.querySelector('.side-text').onscroll = (e) => {
      const other = ui.panels.find((v) => v !== el).querySelector('.side-text');
      const y = e.target.scrollTop;
      if (Math.abs(other.scrollTop - y) > 1 && y <= other.scrollHeight - other.clientHeight)
        other.scrollTop = y;
    };
  });
  for (const el of document.querySelectorAll('.console input,#live-query'))
    el.addEventListener(
      'input',
      () => {
        if (compareUI === ui) updateEditor(ui);
      },
      { signal: (ui.inputs ??= new AbortController()).signal },
    );
  $('#edit-layer').onchange = (e) => setPairLayer(+e.target.value);
  $('#pair-call').onchange = (e) => selectPairStep(+e.target.value, 0);
  $('#pair-index').oninput = (e) => selectPairStep(p.call, +e.target.value);
  $('#pair-unit').oninput = (e) => {
    if (!e.target.validity.valid) {
      $('[data-do=pair-unit-toggle]').disabled = true;
      return;
    }
    if (e.target.validity.valid) {
      p.unit = e.target.valueAsNumber;
      updateEditor(ui);
      if (p.mode === 'unit') paintCompare();
    }
  };
  const map = $('#unit-map');
  const cell = (e) => {
    const rect = map.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(
        8191,
        Math.floor((64 * (e.clientY - rect.top)) / rect.height) * 128 +
          Math.min(127, Math.floor((128 * (e.clientX - rect.left)) / rect.width)),
      ),
    );
  };
  map.onpointermove = (e) => {
    const i = cell(e);
    map.title = 'Neuron ' + i + ' · ' + valuePair(ui, 'ff', i) + ' · Click to select';
  };
  map.onclick = (e) => {
    p.unit = cell(e);
    p.mode = 'unit';
    paintCompare();
  };
  return ui;
}
function showPairMode(mode) {
  const p = pairState();
  p.mode = mode;
  paintCompare();
}
function setPairLayer(layer) {
  const p = pairState();
  p.layer = Math.max(0, Math.min(39, layer));
  paintCompare();
}
function compareCamera(method, k) {
  compareUI?.worlds.forEach((w) => w[method](k));
}
function pairPick(kind, i) {
  const p = pairState();
  if (kind === 'layer') {
    p.layer = i;
    p.mode = 'block';
  }
  if (kind === 'head') {
    p.head = i;
    p.mode = 'head';
  }
  if (kind === 'unit') {
    p.unit = i;
    p.mode = 'unit';
  }
  if (kind === 'metric') p.mode = i === 'ff' ? 'unit' : 'layers';
  if (kind === 'stack') p.mode = 'layers';
  if (kind === 'coordinate') {
    const ui = compareUI;
    if (ui) toast('Head ' + (p.head + 1) + ' · [' + (i % 64) + '] ' + valuePair(ui, 'heads', i));
    return;
  }
  paintCompare();
}
function switchWorlds(ui) {
  const { mode } = ui.p;
  const kind = mode === 'route' ? 'route' : 'granite';
  if (ui.mode === kind) return;
  ui.worlds.forEach((w) => w.dispose());
  ui.mode = kind;
  ui.worlds = ui.panels.map((el, i) => {
    const mount = el.querySelector('.duo-scene');
    mount.querySelector('canvas').replaceWith(document.createElement('canvas'));
    mount.querySelector('canvas').setAttribute('aria-label', i ? 'Run B model' : 'Run A model');
    const sync = (pose) => ui.worlds[1 - i]?.sync?.(pose);
    if (kind === 'granite') return graniteWorld(mount, pairPick, sync);
    return makeTraceView(
      mount,
      (index) => {
        const e = ui.p.records?.[i].events[index];
        if (e?.turn) selectPairStep(e.turn - 1, 0);
      },
      sync,
    );
  });
}
function compareInfoFrame(record, call, index) {
  const t = record?.frame.turns[call],
    token = t?.tokens[index];
  if (!token?.frame) return null;
  const d = token.frame;
  return {
    token,
    pieces: t.context.pieces.concat(t.tokens.slice(0, index).map((v) => v.piece)),
    position: d.position,
    data: unpackGranite(d.bins),
    key: d.key,
  };
}
function actionLabel(c) {
  return (
    c.name +
    '(' +
    Object.entries(c.args || {})
      .map(([key, v]) => key + '=' + JSON.stringify(v))
      .join(', ') +
    ')'
  );
}
function shortResult(c) {
  const v = c.result;
  if (!v) return c.phase;
  if (v.error) return v.error;
  if (v.available != null) return v.available + ' on shelf';
  if (v.packed != null) return v.packed + ' packed';
  if (v.in_parcel != null) return v.in_parcel + ' in parcel';
  if (v.total_cents != null) return v.total_cents + '¢';
  if (v.passed != null) return v.passed + ' / ' + v.total + ' passed';
  if (v.losses) return 'loss ' + v.final_loss.toPrecision(4);
  if (v.matches) return v.matches.map((d) => d.id).join(', ');
  if (v.reachable != null) return v.reachable ? 'reachable' : 'unreachable';
  return v.value ?? c.phase;
}
function saveComparison() {
  const p = pairState();
  if (!p.records) return;
  const contents = {
    schema: 'tokenscope-pair-v1',
    spec: p.spec,
    baseline: p.records[0].events,
    edited: p.records[1].events,
  };
  const blob = new Blob(
    [
      JSON.stringify(contents, (k, v) =>
        k === 'key' && typeof v === 'string' && /^[0-9a-f]{32}-\d+-\d+$/.test(v) ? undefined : v,
      ),
    ],
    { type: 'application/json' },
  );
  const link = document.createElement('a');
  link.download = 'granite-' + labState.id + '-comparison.json';
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
function valuePair(ui, key, index) {
  return ui.raw.map((raw) => (raw ? Number(raw[key][index].toPrecision(4)) : '—')).join(' → ');
}
function pairRMS(a, b) {
  if (!a || !b || a.length !== b.length) return null;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (b[i] - a[i]) ** 2;
  return Math.sqrt(sum / a.length);
}
function updateEditor(ui) {
  const { p } = ui,
    l = p.layer,
    mask = p.draft;
  const layerOff = mask.some((e) => e.kind === 'layer' && e.layer === l);
  const off = (kind, index) => mask.some((e) => sameEdit(e, { kind, layer: l, index }));
  const dirty = p.spec && JSON.stringify(p.spec) !== JSON.stringify(compareSpec());
  const notice = $('#edit-notice');
  notice.classList.toggle('pending', !!dirty);
  notice.textContent =
    isPages && !liveModelOK()
      ? 'Load Granite to compare on this device. The first download is 2.1 GB.'
      : !liveModelOK() && liveLab.status !== 'Checking'
        ? 'Local model unavailable. Check the TokenScope host.'
        : dirty
          ? 'Changes pending. Run pair to update both sides.'
          : liveLab.abort
            ? 'Running ' + (ui.busy === 0 ? 'A · baseline' : 'B · edited') + ' on this device…'
            : !mask.length
              ? 'No edits. Both runs will use the same model.'
              : mask.length + ' disabled in B · weights unchanged';
  $('#edit-chips').innerHTML = mask
    .map(
      (e, i) =>
        '<button data-do="pair-remove" data-value="' +
        i +
        '" title="Restore ' +
        editName(e) +
        '">' +
        editName(e) +
        icon('x', 12) +
        '</button>',
    )
    .join('');
  $('#edit-layer').value = l;
  $('#edit-bypass').textContent = (layerOff ? 'Restore' : 'Disable') + ' layer ' + (l + 1);
  $('#edit-bypass').setAttribute('aria-pressed', layerOff);
  $('[data-do=pair-clear]').disabled = !!liveLab.abort || !mask.length;
  for (const b of document.querySelectorAll('#edit-heads button')) {
    const i = +b.dataset.value,
      disabled = off('head', i);
    b.disabled = layerOff || !!liveLab.abort;
    b.setAttribute('aria-pressed', disabled || layerOff);
    b.title = (disabled ? 'Restore' : 'Disable') + ' layer ' + (l + 1) + ', head ' + (i + 1);
    b.classList.toggle('inspecting', p.head === i);
  }
  $('#edit-heads').previousElementSibling.querySelector('small').textContent = layerOff
    ? 'Layer disabled'
    : 'Click to toggle';
  const nOff = off('neuron', p.unit);
  const field = $('#pair-unit');
  if (document.activeElement !== field) field.value = p.unit;
  const unitToggle = $('[data-do=pair-unit-toggle]');
  unitToggle.textContent = (nOff ? 'Restore' : 'Disable') + ' N' + p.unit;
  unitToggle.setAttribute('aria-pressed', nOff || layerOff);
  unitToggle.disabled = layerOff || !!liveLab.abort;
  for (const b of document.querySelectorAll('#edit-bypass,[data-do=pair-remove],[data-do=pair-example]'))
    b.disabled = !!liveLab.abort;
  const values = ui.samples.map((v) => (v ? Number(v.data[l].energy[p.head].toPrecision(3)) : '—'));
  $('#head-stat').textContent = 'H' + (p.head + 1) + ' RMS  ' + values.join(' → ');
  $('#unit-stat').textContent = 'N' + p.unit + '  ' + valuePair(ui, 'ff', p.unit);
  const diff = pairRMS(ui.raw[0]?.res, ui.raw[1]?.res);
  $('#unit-delta').textContent =
    ui.problem ||
    (diff != null
      ? 'Layer output Δ RMS  ' + diff.toPrecision(4)
      : 'Pick a unit on the baseline map or enter its index.');
  $('[data-do=pair-peak]').disabled = !ui.raw[0];
  const map = $('#unit-map');
  if (ui.lastMap !== ui.raw[0]) {
    const ctx = map.getContext('2d'),
      v = ui.raw[0]?.ff;
    ctx.clearRect(0, 0, 128, 64);
    if (v) {
      const image = ctx.createImageData(128, 64);
      const scale = 120 / Math.max(0.00001, ui.samples[0].data[l].ffRms);
      for (let j = 0; j < 8192; j++) {
        const x = v[j],
          k = 4 * j;
        image.data[k] = x < 0 ? 180 : 90;
        image.data[k + 1] = x < 0 ? 130 : 245;
        image.data[k + 2] = x < 0 ? 255 : 207;
        image.data[k + 3] = Math.min(255, 20 + Math.abs(x) * scale);
      }
      ctx.putImageData(image, 0, 0);
    }
    ui.lastMap = ui.raw[0];
  }
  $('.map-pair').classList.toggle('empty', !ui.raw[0]);
  const dot = $('.map-pair i');
  dot.style.left = (((p.unit % 128) + 0.5) / 128) * 100 + '%';
  dot.style.top = ((Math.floor(p.unit / 128) + 0.5) / 64) * 100 + '%';
  dot.hidden = !ui.raw[0];
}
function loadPairData(ui) {
  const { p } = ui;
  const keys = ui.samples.map((s) => s && s.key + '/' + p.layer);
  const request = keys.join('|');
  if (request === ui.key) return;
  ui.key = request;
  ui.fetch?.abort();
  const ctrl = (ui.fetch = new AbortController());
  ui.raw = keys.map((k) => ui.cache.get(k) || null);
  ui.problem = '';
  keys.forEach(async (k, i) => {
    if (!k || ui.raw[i]) return;
    try {
      const raw = await fetchLayer(k, ui.samples[i].position, ctrl.signal);
      if (ui !== compareUI || ctrl.signal.aborted) return;
      ui.raw[i] = raw;
      ui.cache.set(k, raw);
      if (ui.cache.size > 64) ui.cache.delete(ui.cache.keys().next().value);
    } catch (e) {
      if (ui !== compareUI || ctrl.signal.aborted) return;
      ui.problem = e.message;
    }
    updateEditor(ui);
    if (p.mode !== 'route') paintWorlds(ui);
  });
}
function paintWorlds(ui) {
  const { p } = ui;
  switchWorlds(ui);
  const n = Math.max(1, ...(p.records || []).map((r) => r.frame.turns.length));
  for (let i = 0; i < 2; i++) {
    const world = ui.worlds[i],
      panel = ui.panels[i],
      record = p.records?.[i],
      f = record?.frame;
    const holder = panel.querySelector('.duo-scene');
    const blank = holder.querySelector('.pane-empty');
    const show = (text) => {
      blank.textContent = text;
      blank.hidden = !text;
      holder.classList.toggle('no-frame', !!text);
    };
    if (p.mode === 'route') {
      const empty = { turns: [], model: modelName(), history: [], index: -1, run: 0 };
      world.show({ ...(f || empty), slots: n }, 'route', ui.busy === i);
      show(
        record && !f.started
          ? f.error
            ? 'Run failed'
            : ui.busy === i
              ? 'Loading Granite…'
              : ui.busy === 0
                ? 'Waiting for baseline…'
                : 'No run'
          : '',
      );
      continue;
    }
    const sample = ui.samples[i],
      raw = ui.raw[i];
    if (!sample) {
      show(
        !record
          ? 'Run a pair to see the measured layers'
          : !f.started
            ? 'Waiting for run…'
            : !f.done && ui.busy === i
              ? 'Decoding…'
              : 'No matching token',
      );
      continue;
    }
    if (!raw && p.mode !== 'layers') {
      show(ui.problem ? 'Full frame expired' : 'Loading activations…');
      continue;
    }
    show('');
    const edits = i ? p.spec.edits : [];
    const disabled = edits.filter((e) => e.kind === 'layer').map((e) => e.layer);
    const muted = edits.filter((e) => e.kind === 'head' && e.layer === p.layer).map((e) => e.index);
    const neurons = edits.filter((e) => e.kind === 'neuron' && e.layer === p.layer).map((e) => e.index);
    const offLayer = disabled.includes(p.layer);
    const options = {
      ...sample,
      peer: ui.raw[1 - i],
      peerData: ui.samples[1 - i]?.data,
      disabled,
      muted,
      offLayer,
      offHead: offLayer || muted.includes(p.head),
      neurons,
      unit: p.mode === 'unit' ? p.unit : null,
    };
    world.update(
      sample.data,
      raw,
      p.layer,
      p.head,
      p.mode !== 'layers',
      'res',
      p.mode === 'head' || p.mode === 'unit',
      options,
    );
  }
}
function compareOutcome(ui, record, i) {
  const p = ui.p,
    f = record?.frame,
    el = ui.panels[i];
  el.querySelector('[data-do=pair-details]').disabled = !f?.started;
  const done = f?.done;
  const running = ui.busy === i;
  const status = el.querySelector('.side-status');
  status.textContent = running
    ? 'Generating…'
    : done
      ? done === 'Run ended'
        ? f.history.length + ' tokens · ' + f.calls + ' calls'
        : done
      : 'Ready';
  el.classList.toggle('running', running);

  const val = el.querySelector('.side-value'),
    desc = el.querySelector('.side-text'),
    sample = ui.samples[i];
  val.title = sample
    ? 'Selected token ' +
      gWord(sample.token.piece) +
      ' · ' +
      (Math.exp(sample.token.lp) * 100).toFixed(6) +
      '%'
    : '';
  val.innerHTML = sample
    ? '<span>' +
      esc(gWord(sample.pieces.at(-1))) +
      '</span>' +
      icon('arrow', 13) +
      '<b>' +
      esc(gWord(sample.token.piece)) +
      '</b><code>' +
      pct(Math.exp(sample.token.lp)) +
      '</code>'
    : '<span>' +
      (!record
        ? i
          ? 'Same inputs · edits applied'
          : 'Unmodified Granite'
        : !f.started
          ? 'Awaiting first token'
          : !done
            ? 'Decoding…'
            : 'No token at this position') +
      '</span>';
  if (!f) {
    el._out = null;
    desc.innerHTML =
      '<p class="pair-wait">' +
      (i ? 'Select what to disable, then inspect the result.' : 'Run pair tests the original model first.') +
      '</p>';
    return;
  }
  const other = p.records[1 - i],
    count = Math.max(record.calls.length, other.calls.length);
  let html = '';
  const calls = Array.from({ length: count }, (_, j) => {
    const c = record.calls[j],
      cmp = other.calls[j];
    const differs = ui.busy < 0 && (!c || !cmp || callIdentity(c) !== callIdentity(cmp));
    if (!c) return '<div class="pair-action absent">' + (ui.busy >= 0 ? '…' : 'No call') + '</div>';
    return (
      '<button class="pair-action ' +
      (differs ? 'different' : '') +
      '" data-do="pair-act" data-value="' +
      (c.num - 1) +
      '" title="' +
      esc('Call ' + c.num + ' · ' + actionLabel(c) + ' · ' + JSON.stringify(c.result ?? c.phase)) +
      '">' +
      '<small>' +
      pad(c.num) +
      '</small><b>' +
      esc(actionLabel(c)) +
      '</b><span>' +
      esc(shortResult(c)) +
      '</span></button>'
    );
  }).join('');
  if (f.inventory) {
    const v = f.inventory;
    html +=
      '<div class="inventory-line ' +
      (!v.parcel || !v.inspected ? 'warning' : '') +
      '">' +
      (v.inspected ? 'Inspected' : 'No inspection') +
      ' · ' +
      v.parcel +
      ' packed · ' +
      v.shelf +
      ' on shelf</div>';
  }
  if (record.answer) html += '<div class="pair-answer">' + highlightAnswer(ui, i) + '</div>';
  if (calls) html += '<div class="pair-actions">' + calls + '</div>';
  if (f.error) html += '<p class="problem">' + esc(f.error) + '</p>';
  if (!done && !record.answer) html += '<p class="pair-wait">' + (running ? 'Running…' : '') + '</p>';
  if (done && !record.answer && !f.error) html += '<p class="pair-wait">No final text</p>';
  if (el._out !== html) {
    el._out = html;
    desc.innerHTML = html;
  }
}
function highlightAnswer(ui, i) {
  const p = ui.p,
    orig = p.records[i].answer,
    peer = p.records[1 - i].answer;
  if (ui.busy >= 0 || orig === peer) return esc(orig);
  let left = 0,
    right = 0;
  while (left < Math.min(orig.length, peer.length) && orig[left] === peer[left]) left++;
  while (
    right < Math.min(orig.length, peer.length) - left &&
    orig[orig.length - right - 1] === peer[peer.length - right - 1]
  )
    right++;
  return (
    esc(orig.slice(0, left)) +
    '<mark>' +
    esc(orig.slice(left, orig.length - right)) +
    '</mark>' +
    esc(orig.slice(orig.length - right))
  );
}
function pairLengths(p) {
  if (!p.records) return [];
  const counts = p.records.map((r) => r.frame.turns);
  return Array.from({ length: Math.max(counts[0].length, counts[1].length) }, (_, i) =>
    Math.max(0, ...counts.map((a) => a[i]?.tokens.length || 0)),
  );
}
function alignPair(ui) {
  const { p } = ui;
  const counts = pairLengths(p),
    cursor = $('#pair-index');
  if (p.follow && ui.busy >= 0) {
    const turns = p.records[ui.busy].frame.turns;
    p.call = Math.max(0, turns.length - 1);
    p.index = Math.max(0, (turns.at(-1)?.tokens.length || 1) - 1);
  }
  const selector = $('#pair-call');
  if (selector.options.length !== counts.length) {
    selector.replaceChildren(...counts.map((_, i) => new Option(i + 1 + ' / ' + counts.length, i)));
  }
  selector.value = p.call;
  selector.disabled = !counts.length;
  const size = counts[p.call] || 0;
  document.querySelectorAll('[data-do=pair-step]').forEach((b) => (b.disabled = !counts.length));
  $('#pair-seek').hidden = !p.records;
  p.index = Math.max(0, Math.min(p.index, size - 1));
  cursor.max = Math.max(0, size - 1);
  cursor.value = p.index;
  cursor.disabled = !size;
  $('#pair-count').textContent = (size ? p.index + 1 : 0) + ' / ' + size;
  ui.samples = [0, 1].map((i) => {
    const f = p.records?.[i].frame.turns[p.call]?.tokens[p.index]?.frame;
    return f && ui.samples?.[i]?.key === f.key
      ? ui.samples[i]
      : compareInfoFrame(p.records?.[i], p.call, p.index);
  });
  const [a, b] = ui.samples;
  const bar = $('#pair-bars');
  const delta = a && b ? a.data.map((row, i) => pairRMS(row.bins, b.data[i].bins)) : [];
  const peak = Math.max(1e-12, ...delta);
  bar.innerHTML = Array.from(
    { length: 40 },
    (_, i) =>
      '<button aria-label="Compare layer ' +
      (i + 1) +
      '" title="Layer ' +
      (i + 1) +
      ' · ' +
      (delta.length ? 'RMS-bin difference ' + delta[i].toPrecision(4) : 'Waiting') +
      '" data-do="pair-bar" data-value="' +
      i +
      '" class="' +
      (i === p.layer ? 'at' : '') +
      '" style="--height:' +
      Math.max(6, Math.sqrt((delta[i] || 0) / peak) * 100) +
      '%"></button>',
  ).join('');
  let context = '';
  if (a && b) {
    const ta = p.records[0].frame.turns[p.call],
      tb = p.records[1].frame.turns[p.call];
    const same =
      ta.context.ids.length === tb.context.ids.length &&
      ta.context.ids.every((id, i) => id === tb.context.ids[i]) &&
      ta.tokens.slice(0, p.index).every((t, i) => t.frame.id === tb.tokens[i].frame.id);
    context = same ? 'Same prefix' : 'Different prefixes · aligned by position';
    if (same && a.token.frame.id === b.token.frame.id) {
      context += '　/　P(chosen token) ' + shiftLabel(100 * (Math.exp(b.token.lp) - Math.exp(a.token.lp)));
    }
  }
  $('#pair-note').textContent = 'Layer 1–40 · RMS-bin difference' + (context ? '　/　' + context : '');
  loadPairData(ui);
}
function paintCompare() {
  const ui = compareUI || mountCompare(),
    p = ui.p;

  document.querySelectorAll('[data-do=trace-view]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.value === 'compare');
    b.disabled = (b.dataset.value === 'tokens' && !runState().events.length) || !!liveLab.abort;
  });
  document
    .querySelectorAll('#duo [data-do=pair-mode]')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.value === p.mode));
  $('#export-run').textContent = 'Save pair';
  $('#export-run').disabled = !p.records || ui.busy >= 0;
  $('[data-do=pair-play]').disabled = !p.records || ui.busy >= 0;
  $('[data-do=pair-play]').innerHTML = icon(ui.timer ? 'pause' : 'play', 15);
  alignPair(ui);
  updateEditor(ui);
  paintWorlds(ui);
  for (let i = 0; i < 2; i++) compareOutcome(ui, p.records?.[i], i);
  let summary;
  if (!p.records) {
    summary = '<span>Two independent runs · identical starting conditions</span>';
  } else if (ui.busy >= 0) {
    summary =
      '<span>Running ' +
      (ui.busy ? 'B with edits' : 'A without edits') +
      ' · ' +
      p.records[ui.busy].frame.history.length +
      ' tokens</span>';
  } else {
    const diff = firstDifference(p.records);
    const shift = peakShift(p.records);
    const failed = p.records.some((r) => r.frame.done !== 'Run ended');
    const same = p.records[0].answer === p.records[1].answer;
    const edited = p.spec.edits.map(editName).join(', ') || 'Control';
    summary =
      '<strong title="' +
      esc(edited) +
      '">' +
      esc(edited) +
      '</strong><span>' +
      (failed ? 'Incomplete pair' : same ? 'Same output' : 'Output changed') +
      '</span>' +
      (diff.action < 0
        ? '<span>' + (failed ? 'Observed calls match' : 'Same tool path') + '</span>'
        : '<button class="link" data-do="pair-decision">Tool change ' +
          (diff.action + 1) +
          icon('right', 13) +
          '</button>') +
      (diff.token
        ? '<button class="link" data-do="pair-split">First split · Call ' +
          (diff.token.call + 1) +
          ' · Token ' +
          (diff.token.index + 1) +
          icon('right', 13) +
          '</button>'
        : '<span>' + (failed ? 'No observed split' : 'Same tokens') + '</span>') +
      (shift && !failed
        ? '<button class="link shift-link" data-do="pair-shift" title="Largest shift for a shared chosen token with the same prefix">Peak shift ' +
          shiftLabel(shift.delta) +
          icon('right', 13) +
          '</button>'
        : '');
  }
  $('#pair-summary').innerHTML = summary;
}
function selectPairStep(call, index, keep = false) {
  const ui = compareUI;
  if (!ui) return;
  if (!keep) {
    clearInterval(ui.timer);
    ui.timer = null;
  }
  const p = ui.p;
  p.follow = false;
  p.call = Math.max(0, Math.min(call, pairLengths(p).length - 1));
  p.index = index;
  if (p.mode === 'route') p.mode = 'layers';
  paintCompare();
}
function stepPair(d, play = false) {
  const p = pairState(),
    sizes = pairLengths(p);
  if (!sizes.length) return;
  let call = p.call,
    index = p.index + d;
  if (index < 0 && call > 0) {
    call--;
    index = sizes[call] - 1;
  }
  if (index >= sizes[call] && call < sizes.length - 1) {
    call++;
    index = 0;
  } else if (play && index >= sizes[call]) {
    clearInterval(compareUI.timer);
    compareUI.timer = null;
  }
  selectPairStep(call, index, play);
}
function pairPlay() {
  const ui = compareUI,
    p = ui.p;
  if (ui.timer) {
    clearInterval(ui.timer);
    ui.timer = null;
    paintCompare();
    return;
  }
  const sizes = pairLengths(p);
  if (!sizes.length) return;
  if (p.call === sizes.length - 1 && p.index === sizes.at(-1) - 1) selectPairStep(0, 0);
  ui.timer = setInterval(() => stepPair(1, true), 310);
  paintCompare();
}
function compareKey(k) {
  if (k === 'escape') {
    if (liveLab.abort) cancelPair();
    else if (pairState().mode === 'route') actions['trace-view']('route');
    else showPairMode('route');
  } else if (k === 'arrowleft' || k === 'arrowright') stepPair(k === 'arrowleft' ? -1 : 1);
  else if (k === ' ' && !liveLab.abort) pairPlay();
  else return false;
  return true;
}
Object.assign(actions, {
  'pair-details': (side) => {
    const p = pairState(),
      r = p.records[side],
      f = r.frame;
    const calls = r.calls
      .map(
        (c) =>
          '<div class="audit"><b>Call ' +
          c.num +
          ' · ' +
          esc(c.name) +
          ' · ' +
          esc(c.phase) +
          '</b><pre>' +
          esc(JSON.stringify({ arguments: c.args, observation: c.result }, null, 2)) +
          '</pre></div>',
      )
      .join('');
    dialog(
      side ? 'B · Edited run' : 'A · Baseline run',
      '<p>' +
        esc(p.spec.prompt) +
        '</p><p>' +
        esc(side ? p.spec.edits.map(editName).join(', ') || 'No changes' : 'No changes') +
        '</p>' +
        (f.inventory
          ? '<p>Host inventory · ' +
            f.inventory.parcel +
            ' in parcel · ' +
            f.inventory.shelf +
            ' on shelf · ' +
            (f.inventory.inspected ? 'inspected' : 'no inspection') +
            '</p>'
          : '') +
        '<div class="model-text">' +
        formatCompletion(r.answer || f.error || 'No text received') +
        '</div>' +
        calls,
    );
  },
  'pair-here': () => openCompare(selectedEdit()),
  'pair-mode': showPairMode,
  'pair-clear': () => {
    pairState().draft = [];
    paintCompare();
  },
  'pair-layer-step': (d) => setPairLayer(pairState().layer + d),
  'pair-bypass': () => toggleEdit('layer'),
  'pair-head': (i) => {
    pairState().head = i;
    toggleEdit('head', i);
  },
  'pair-unit-toggle': () => toggleEdit('neuron', pairState().unit),
  'pair-peak': () => {
    const v = compareUI.raw[0]?.ff;
    if (!v) return;
    let k = 0;
    for (let i = 1; i < v.length; i++) if (Math.abs(v[i]) > Math.abs(v[k])) k = i;
    pairState().unit = k;
    showPairMode('unit');
  },
  'pair-remove': (i) => {
    pairState().draft.splice(i, 1);
    paintCompare();
  },
  'pair-example': (layer) => {
    const p = pairState();
    p.layer = layer;
    p.draft = [{ kind: 'layer', layer }];
    p.mode = 'route';
    paintCompare();
  },
  'pair-act': (i) => selectPairStep(i, 0),
  'pair-step': (d) => stepPair(d),
  'pair-play': pairPlay,
  'pair-bar': (i) => {
    pairState().layer = i;
    showPairMode('block');
  },
  'pair-shift': () => {
    const d = peakShift(pairState().records);
    if (d) selectPairStep(d.call, d.index);
  },
  'pair-split': () => {
    const d = firstDifference(pairState().records).token;
    if (d) selectPairStep(d.call, d.index);
  },
  'pair-decision': () => {
    const p = pairState(),
      i = firstDifference(p.records).action;
    const c = p.records[0].calls[i] || p.records[1].calls[i];
    if (c) selectPairStep(c.num - 1, 0);
  },
});
