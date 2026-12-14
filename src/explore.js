function change(n) {
  return (Math.abs(n) < 0.0005 ? '' : n > 0 ? '+' : '−') + (Math.abs(n) * 100).toFixed(1);
}
function analysisCopy() {
  if (s.view === 'attention') {
    const a = block().attention[s.head],
      j = a.indexOf(Math.max(...a));
    return (
      '“' +
      word(s.tokens[j]) +
      '” at position ' +
      j +
      ' gets ' +
      pct(a[j]) +
      ' of the weight.' +
      (s.muted.has(8 * s.layer + s.head)
        ? ' This head is muted. Its weights are shown before muting.'
        : ' The bars below show the whole layer’s output.')
    );
  }
  const top = sorted(s.baseProbs)[0];
  if (!s.muted.size)
    return 'All 40 heads are active. Select one to see how the next token probabilities change.';
  return (
    '“' +
    word(top) +
    '” moves from ' +
    pct(s.baseProbs[top]) +
    ' to ' +
    pct(s.probs[top]) +
    '. Changes shown below are in percentage points.'
  );
}
function renderAnalysis() {
  if (s.view === 'attention') renderAttention();
  if (s.view === 'lab') renderLab();
}
function renderAttention() {
  const a = block().attention[s.head];
  const muted = s.muted.has(s.layer * 8 + s.head);
  const n = s.tokens.length;
  const start = Math.max(0, Math.min(s.pos - 9, n - 20)),
    end = Math.min(n, start + 20);
  const span = Array.from({ length: end - start }, (_, i) => i + start);
  const heading =
    '<div class="row explore-title"><h1>Attention map</h1><div class="flex">' +
    select(
      'layer',
      stages.slice(1, 6).map((n, i) => [i, n]),
      s.layer,
      'Choose layer',
    ) +
    select(
      'head',
      Array.from({ length: 8 }, (_, i) => [i, 'Head ' + (i + 1)]),
      s.head,
      'Choose attention head',
    ) +
    '</div></div>';
  const table =
    '<div class="table-wrap ' +
    (span.length <= 10 ? 'complete' : '') +
    '"><table class="heat"><thead><tr><td></td>' +
    span.map((j) => '<th scope="col" title="Position ' + j + '">' + word(s.tokens[j]) + '</th>').join('') +
    '</tr></thead><tbody>' +
    span
      .map((i) => {
        const weights = s.history[i].layers[s.layer].attention[s.head];
        return (
          '<tr class="' +
          (s.pos === i ? 'here' : '') +
          '"><th scope="row"><button data-do="token" data-value="' +
          i +
          '" title="Position ' +
          i +
          '">' +
          word(s.tokens[i]) +
          '</button></th>' +
          span
            .map((j) =>
              j > i
                ? '<td class="future" title="Masked future position"></td>'
                : '<td><button data-do="token" data-value="' +
                  i +
                  '" style="--a:' +
                  (0.045 + weights[j] ** 0.66 * 0.92) +
                  ';color:' +
                  (weights[j] > 0.245 ? '#031b15' : '#dcfff7') +
                  '" title="' +
                  esc(
                    piece(s.tokens[i]) +
                      ' [' +
                      i +
                      '] → ' +
                      piece(s.tokens[j]) +
                      ' [' +
                      j +
                      '] · ' +
                      pct(weights[j]),
                  ) +
                  '">' +
                  (span.length <= 10 ? Math.round(weights[j] * 100) + '%' : '') +
                  '</button></td>',
            )
            .join('') +
          '</tr>'
        );
      })
      .join('') +
    '</tbody></table></div>';
  const list = sorted(a)
    .map(
      (i) =>
        '<button data-do="token" data-value="' +
        i +
        '" title="Follow position ' +
        i +
        '"><small>' +
        pad(i) +
        '</small>' +
        word(s.tokens[i]) +
        '<span>' +
        pct(a[i]) +
        '</span><i style="width:' +
        a[i] * 100 +
        '%"></i></button>',
    )
    .join('');
  $('#analysis').innerHTML =
    heading +
    '<p>Read across a row to see how much each token draws from the others. Future tokens are masked.</p>' +
    '<div class="attention-layout"><div class="map"><div class="row"><h3>From row to column</h3><span class="scale">0% <i></i> 100%</span></div>' +
    table +
    '<p class="micro">' +
    (n > 20
      ? 'Showing positions ' + start + '–' + (end - 1) + '. Select a prompt token to move the window. '
      : '') +
    'BOS marks the start of the story. Values are rounded.</p></div>' +
    '<div class="weights"><h3>Weights for “' +
    word(token()) +
    '”</h3><div>' +
    list +
    '</div>' +
    '<button class="outline" data-do="mute" data-value="' +
    (s.layer * 8 + s.head) +
    '">' +
    (muted ? 'Restore' : 'Mute') +
    ' this head</button></div></div>' +
    '<div class="row analysis-foot"><p>Heads ' +
    (2 * Math.floor(s.head / 2) + 1) +
    ' and ' +
    (2 * Math.floor(s.head / 2) + 2) +
    ' share keys and values. Each has its own query.</p>' +
    '<button class="link" data-do="math">Inspect query ' +
    icon('diagonal', 15) +
    '</button></div>';
}

// For each cell, rerun the same prefix with exactly that head muted. Cache
// separate logits so temperature changes don't require forty new passes.
let scan = {};
function scanPrefix() {
  return s.tokens.slice(0, s.pos + 1).join(',');
}
// A worker needs only the original input and per-head mixture at the muted
// layer. Up to four workers share the 40 independent jobs, one at a time.
let scanPool = [];
let noWorkers = false;
function scanWorker() {
  let engine, base;
  self.onmessage = ({ data }) => {
    if (data.checkpoint) engine = createModel(data.checkpoint, data.vocabulary);
    if (data.base) base = data.base;
    if (data.id !== undefined) {
      const values = engine.scanHead(base, data.id);
      self.postMessage({ key: data.key, id: data.id, values }, [values.buffer]);
    }
  };
}
function haltScan() {
  for (const w of scanPool) w.terminate();
  scanPool = [];
  scan.busy = false;
}
function scheduleScan() {
  const key = scanPrefix();
  if (scan.key !== key) {
    if (scan.busy) haltScan();
    scan = { key, logits: [], busy: false };
  }
  const job = scan;
  if (job.busy || job.logits.filter(Boolean).length === 40) return;
  const base = s.baseline
    .slice(0, s.pos + 1)
    .map((t) => ({ layers: t.layers.map(({ input, mix }) => ({ input, mix })) }));
  // Send one intervention from each cost tier per round, longest first.
  const queue = Array.from({ length: 40 }, (_, i) => i).filter((i) => !job.logits[i]);
  job.busy = true;
  let refresh = false;
  function storeResult(id, values) {
    job.logits[id] = values;
    job.busy = job.logits.filter(Boolean).length !== 40;
    if (!refresh) {
      refresh = true;
      requestAnimationFrame(() => {
        refresh = false;
        if (scan === job) updateScan();
      });
    }
  }
  function fallback() {
    if (scan !== job) return;
    const start = performance.now();
    do {
      const i = queue.shift();
      storeResult(i, model.scanHead(base, i));
    } while (queue.length && performance.now() - start < 12);
    if (queue.length) setTimeout(fallback, 0);
  }
  if (noWorkers || !window.Worker) {
    setTimeout(fallback, 0);
    return;
  }
  function fail() {
    if (scan !== job || noWorkers) return;
    haltScan();
    noWorkers = true;
    scheduleScan();
  }
  try {
    if (!scanPool.length) {
      const url = URL.createObjectURL(
        new Blob([createModel.toString(), '\n(', scanWorker.toString(), ')()'], { type: 'text/javascript' }),
      );
      try {
        const count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 3) - 1));
        for (let i = 0; i < count; i++) {
          const w = new Worker(url);
          scanPool.push(w);
          w.postMessage({ checkpoint: model.checkpoint, vocabulary: model.vocabulary });
        }
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    for (const worker of scanPool) {
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        if (scan !== job || data.key !== key) return;
        storeResult(data.id, data.values);
        if (queue.length) worker.postMessage({ key, id: queue.shift() });
      };
      if (queue.length) worker.postMessage({ base, key, id: queue.shift() });
    }
  } catch {
    fail();
  }
}
function updateScan() {
  if (s.view !== 'lab') return;
  const reference = sorted(s.baseProbs)[0];
  let most = 0,
    best = -1;
  scan.logits.forEach((logits, i) => {
    const newProb = model.softmax(logits, s.temperature)[reference],
      delta = newProb - s.baseProbs[reference];
    const cell = $('#h' + i);
    const strength = Math.min(1, Math.abs(delta) * 7);
    cell.style.background =
      'rgba(' + (delta >= 0 ? '71,228,188' : '255,139,110') + ',' + (0.065 + strength * 0.35) + ')';
    cell.style.color = delta >= 0 ? '#9aebd4' : '#ffb19f';
    cell.querySelector('span').textContent = change(delta);
    cell.title =
      'Layer ' +
      (1 + (i >> 3)) +
      ', head ' +
      ((i % 8) + 1) +
      ' alone · ' +
      pct(s.baseProbs[reference]) +
      ' → ' +
      pct(newProb);
    if (Math.abs(delta) > Math.abs(most) || best === -1) {
      most = delta;
      best = i;
    }
  });
  if (scan.logits.filter(Boolean).length === 40) {
    const el = $('#suggestion');
    el.innerHTML =
      '<p>Largest change for “' +
      word(reference) +
      '” <b>' +
      change(most) +
      ' pp</b></p>' +
      '<button class="outline" data-do="isolate" data-value="' +
      best +
      '">Try layer ' +
      ((best >> 3) + 1) +
      ', head ' +
      ((best % 8) + 1) +
      icon('arrow', 15) +
      '</button>';
  } else
    $('#suggestion').textContent =
      'Testing individual heads… ' + scan.logits.filter(Boolean).length + ' / 40';
}
function renderLab() {
  const reference = sorted(s.baseProbs)[0];
  $('#analysis').innerHTML =
    '<div class="row explore-title"><h1>Mute attention heads</h1><button class="plain" data-do="restore" ' +
    (!s.muted.size ? 'disabled' : '') +
    '>' +
    icon('reset', 15) +
    'Restore all</button></div>' +
    '<p>Each cell shows how much the chance of “' +
    word(reference) +
    '” changes when you silence that head alone, in percentage points (pp). Click cells to combine changes.</p>' +
    '<div class="lab-map"><div class="row"><h3>Effect on “' +
    word(reference) +
    '”</h3><span class="micro">Baseline ' +
    pct(s.baseProbs[reference]) +
    '</span></div>' +
    '<div class="head-grid"><span></span>' +
    Array.from({ length: 8 }, (_, i) => '<span>H' + (i + 1) + '</span>').join('') +
    Array.from(
      { length: 5 },
      (_, l) =>
        '<span>Layer ' +
        (l + 1) +
        '</span>' +
        Array.from({ length: 8 }, (_, h) => {
          const i = l * 8 + h;
          return (
            '<button data-do="mute" data-value="' +
            i +
            '" id="h' +
            i +
            '" aria-pressed="' +
            s.muted.has(i) +
            '" aria-label="Mute layer ' +
            (l + 1) +
            ' head ' +
            (h + 1) +
            '"><span>…</span></button>'
          );
        }).join(''),
    ).join('') +
    '</div>' +
    '<div class="row"><span class="micro"><span class="loss">− Decrease</span>　<span class="gain">+ Increase</span></span><span class="micro">' +
    s.muted.size +
    ' / 40 muted</span></div></div>' +
    '<div class="row analysis-foot" id="suggestion" aria-live="off"></div>' +
    '<div class="comparison"><h3>Combined result</h3><p>Top prediction with all heads <b>' +
    word(reference) +
    ' · ' +
    pct(s.baseProbs[reference]) +
    '</b> ' +
    icon('arrow', 14) +
    ' current <b>' +
    word(s.best[0]) +
    ' · ' +
    pct(s.probs[s.best[0]]) +
    '</b></p>' +
    '<p class="micro">Muted heads contribute zero at every position. Their effects can interact, so the combined result is recalculated. Muting stays active in all views until you restore it.</p></div>';
  scheduleScan();
  updateScan();
}
