// The live lab only ever talks to the Rust host that served this exact page.
// The standalone file keeps the reference lessons and never probes localhost.
const liveOrigin = 'http://127.0.0.1:4371';
const isLiveHost = location.origin === liveOrigin;
const liveExamples = {
  reasoning:
    'A workshop packs 6 boxes with 8 kits each and ships 13 kits. How many kits remain? Give a short explanation.',
  agents: 'Pack 4 kits. Check stock, restock only if needed, pack the order, and verify the parcel.',
  coding:
    'Write a JavaScript function price(n) for kits. Each kit is 100 cents. For 10 or more kits, every kit costs 90 cents. Test your expression with test_price before returning the code.',
  tools: 'Quote 7 kits at 250 cents each. Use the quote tool and tell me the total in dollars.',
  robotics: 'Check whether the two-link arm can reach x=1.4, y=0.6, z=0.7 meters. Explain the calculation.',
  retrieval: 'How long do I have to return an item, and what should I bring?',
  vision: 'Describe this image. What objects, shapes and colors do you see?',
  training: 'Fit the line using a learning rate of 0.06 for 8 updates. How did the loss change?',
};
const liveDescriptions = {
  reasoning: 'An initial answer, then a fresh model call with access to a calculator.',
  agents: 'Granite chooses inventory tools. Each run starts with its own shelf and empty parcel.',
  coding: 'The host can test a price expression. Other generated code is displayed only.',
  tools: 'The model can call a quote calculator or evaluate an arithmetic expression.',
  robotics: 'The model can check a two-link arm’s reach and joint angles. No hardware control.',
  retrieval: 'Granite can search four store policies with local Nomic embeddings.',
  vision: 'A local vision model reads the image you select. The image stays on this Mac.',
  training: 'Granite can fit a one-weight regression model and inspect the measured loss.',
};
const liveLab = {
  runs: {},
  scene: null,
  modelList: null,
  abort: null,
  animation: 0,
  lastDraw: 0,
  replay: null,
  lens: 'route',
  status: 'Checking',
  active: null,
  scroll: true,
};
function runState() {
  const id = labState.id;
  return (liveLab.runs[id] ??= {
    events: [],
    pos: -1,
    follow: true,
    prompt: liveExamples[id],
    stock: 2,
    budget: 5,
    run: 0,
  });
}
function modelName() {
  return labState.id === 'vision' ? 'LLaVA Phi-3' : 'Granite 4.1 3B';
}
function liveInfo() {
  if (liveLab.lens === 'compare') return compareInfo();
  if (isPages)
    return dialog(
      'Granite in this browser',
      '<p>Load the verified 2.1 GB Granite checkpoint directly from IBM on Hugging Face or choose an existing file. A dedicated worker runs every token on WebGPU or your CPU. The browser may cache the weights. Prompts and in-memory runs stay on your device.</p><h3>Explore a run</h3><p>Choose Layers before Run, or click a stack in Events. The stack displays 40 layers with 40 heads each. Pick a head to inspect its strongest attention links and 64 output values. The activations come from the very pass that generated the displayed token.</p><p>Drag to orbit, scroll to zoom and use the left and right arrows to navigate tokens. The full frames are rounded to FP16, with a 512 MiB rolling cache. Older tokens retain their layer summaries. The browser has a 1,536-token context.</p><h3>Compare</h3><p>Use Run pair to run the same task with and without your selected changes. The browser executes only built-in tools, including an in-memory inventory, numeric tests and a word-overlap search. Generated code is displayed only. There is no physical robot connection.</p><p>Use the compute badge above the prompt to unload weights or clear cached chunks. Browser arithmetic can produce different text and tool choices from the native Metal decoder.</p>',
    );
  dialog(
    'Live model runs',
    '<p>The Rust host runs the installed Granite weights locally through a measured llama.cpp decoder. The Events graph shows model turns and tool calls. Vision uses a separate model through Ollama.</p><h3>Inside Granite</h3><p>Choose Layers before Run, or click a model stack or zoom into it. The 40 plates show RMS magnitude in 128 groups of 20 output values. Select SwiGLU for groups of 64 gated values. Each plate’s lower five rows show the strongest attention weight of each head. Select a layer to see the signed activations for that step.</p><p>The last input position produces the displayed prediction. The first step uses the final prompt token. Each later step uses the preceding generated token. The full attention chart includes system messages, role markers, tool data and earlier generated tokens. The eight KV groups share keys and values among five heads each.</p><p>Each capture comes from the same computation as its logits. Data is rounded to FP16. The host keeps up to 1.5 GiB of recent full frames in memory. Older tokens retain per-layer summaries. Save trace includes those summaries. Layer CSV exports one complete layer for a selected token. These are numerical measurements, not a transcript of thoughts.</p>' +
      '<h3>Events</h3><p>Mint marks the input and completion. Blue and violet stacks are model calls. Gold blocks are proposed tools, with the host’s result or rejection recorded separately. A second pass in Reasoning uses the original question in a fresh context. A model can still get the answer wrong.</p>' +
      '<h3>Tokens</h3><p>Select a mark in the timeline or choose Tokens. Each branch shows a candidate the runtime returned for that step. Line width tracks probability. Each dot around a turn represents one emitted token piece, up to the last 124. Less likely choices are warmer and farther out. The check mark identifies the emitted piece. These values measure next-token probability. They cannot establish whether a claim is correct. ␣ indicates a space and ↵ a line break.</p>' +
      '<h3>Controls</h3><p>Drag to orbit. Use the wheel or + and − to zoom. In Layers, select a head to see its top eight attention positions and 64 output coordinates. The attention strip scales bar heights by square root for visibility. Esc moves back one level. Click a node or a log entry to inspect it. Arrow keys move one event at a time. Replay uses the recorded events from this run. Jump to live resumes following incoming data.</p>' +
      '<h3>Execution limits</h3><p>Granite chooses from topic-specific functions. Inventory is temporary. Price tests run only the submitted arithmetic expression in a limited Rust interpreter. Generated programs are never passed to a shell. Robotics computes joint angles only. Training fits a separate scalar. Retrieval uses Nomic embeddings. Vision runs LLaVA Phi-3.</p>' +
      '<p>Prompts and traces stay in this tab and the local host. Downloading a trace saves the prompt, model output, token alternatives and tool events. It omits the image.</p>',
  );
}
function stopReplay() {
  clearInterval(liveLab.replay);
  liveLab.replay = null;
}
function stopLocalRun() {
  if (!liveLab.abort) return;
  liveLab.abort.abort();
  liveLab.abort = null;
  const r = liveLab.active;
  if (r) {
    r.events.push({ event: 'cancelled', ms: Math.round(performance.now() - r.start) });
    r.pos = r.events.length - 1;
  }
  liveLab.active = null;
}
function leaveLive() {
  dropCompare();
  gCleanup();
  stopReplay();
  stopLocalRun();
  cancelAnimationFrame(liveLab.animation);
  liveLab.animation = 0;
  liveLab.scene?.dispose();
  liveLab.scene = null;
  document.body.classList.remove('live-page');
  $('.model-btn span').textContent = 'TinyStories 260K';
  $('.model-btn').title = 'About this model';
}
function liveModelOK() {
  if (isPages) return browserLab.status === 'ready';
  const m = liveLab.modelList;
  return (
    !!m &&
    m.models.includes(labState.id === 'vision' ? m.vision : m.model) &&
    (labState.id !== 'retrieval' || m.models.includes(m.embedding))
  );
}
async function checkHost() {
  if (isPages) {
    connectBrowser();
    redrawBrowser();
    return;
  }
  try {
    const res = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(7000) });
    if (!res.ok) throw Error('Not connected');
    liveLab.modelList = await res.json();
    liveLab.status = 'Local';
  } catch {
    liveLab.modelList = null;
    liveLab.status = 'Unavailable';
  }
  if ($('#live-run')) paintLive();
}
function selectLiveTopic(id) {
  if (!Object.hasOwn(systemTopics, id) || id === labState.id) return;
  leaveLive();
  labState.id = id;
  if (id === 'vision' || !['granite', 'compare'].includes(liveLab.lens)) liveLab.lens = 'route';
  history.replaceState(null, '', '#systems/' + id);
  renderLive();
}
function liveHash() {
  history.replaceState(
    null,
    '',
    '#systems/' +
      labState.id +
      (liveLab.lens === 'granite' ? '/layers' : liveLab.lens === 'compare' ? '/compare' : ''),
  );
}
function renderLive() {
  const id = labState.id,
    r = runState();
  if (id === 'vision') liveLab.lens = 'route';
  document.body.classList.add('live-page');
  liveHash();
  $('.model-btn span').textContent = modelName();
  $('.model-btn').title = 'Local inference details';
  $('#systems').innerHTML =
    '<section class="workspace live-work"><div class="topic-tabs">' +
    Object.entries(systemTopics)
      .filter(([key]) => !isPages || key !== 'vision')
      .map(
        ([key, title]) =>
          '<button data-do="live-topic" data-value="' +
          key +
          '" aria-pressed="' +
          (id === key) +
          '">' +
          title +
          '</button>',
      )
      .join('') +
    '</div><section class="console"><div class="console-title"><label for="live-query" class="eyebrow">Task</label><button data-do="live-example" class="link">' +
    icon('reset', 14) +
    'Reset example</button>' +
    (isPages ? '<button id="browser-state" data-do="web-setup">Checking device…</button>' : '') +
    (id === 'agents'
      ? '<label class="number">Stock <input id="live-stock" type="number" min="0" max="1000" value="' +
        r.stock +
        '"></label><label class="number">Call limit <input id="live-budget" type="number" min="1" max="7" value="' +
        r.budget +
        '"></label>'
      : '') +
    (id === 'vision'
      ? '<label class="image-pick">Choose image<input id="live-image" type="file" accept="image/png,image/jpeg,image/webp"></label><img id="live-thumb" alt="Input" hidden>'
      : '') +
    '</div><div class="query-row"><textarea id="live-query" rows="2" maxlength="2400" spellcheck="false" aria-label="Prompt">' +
    esc(r.prompt) +
    '</textarea><button id="live-run" class="primary" data-do="live-run" disabled>Run</button></div>' +
    '<div class="query-note">' +
    esc(liveDescriptions[id]) +
    '</div></section>' +
    '<div class="trace-stage"><div id="trace-world"><canvas aria-label="3D graph of model calls and tool events"></canvas><div class="trace-labels"></div></div>' +
    gMount() +
    '<div class="trace-controls"><div class="lab-switch"><button data-do="trace-view" data-value="route">Events</button><button data-do="trace-view" data-value="tokens">Tokens</button>' +
    (id === 'vision'
      ? ''
      : '<button data-do="trace-view" data-value="granite">Layers</button><button data-do="trace-view" data-value="compare">Compare</button>') +
    '</div>' +
    '<div class="trace-tools">' +
    button('live-minus', 'minus', 'Zoom out') +
    button('live-plus', 'plus', 'Zoom in') +
    button('live-fit', 'fit', 'Reset camera') +
    '</div></div>' +
    '<div id="piece"></div></div>' +
    '<section class="scrubber"><div class="scrub-cap"><span id="live-phase"></span><button class="link" data-do="live-end" id="to-end"></button></div>' +
    '<div class="heat-track"><canvas id="event-strip"></canvas><input type="range" id="live-slider" min="0" max="0" value="0" aria-label="Inspect event"></div>' +
    '<div class="scrub-row">' +
    button('live-prev', 'prev', 'Previous event', '', 'ghost') +
    button('live-replay', 'play', 'Replay this run', '', 'play primary') +
    button('live-next', 'next', 'Next event', '', 'ghost') +
    select(
      'replay-rate',
      [
        [0.1, '0.1×'],
        [0.25, '0.25×'],
        [0.5, '0.5×'],
        [1, '1×'],
        [2, '2×'],
      ],
      0.25,
      'Replay speed',
    ) +
    '<span class="live-legend"><i></i>Model<i></i>Tool<i></i>Result</span><code id="position"></code></div></section></section>' +
    '<aside class="lesson-notes live-notes"><div class="panel-head"><h2>' +
    icon('spark', 18) +
    'Run log</h2><span id="local-badge"></span></div>' +
    '<div id="live-metrics"></div><div id="log-flow"></div>' +
    gAside() +
    '<footer><button data-do="live-info" class="link">' +
    icon('info', 14) +
    'How to read</button><button class="link" id="export-run" data-do="live-save">' +
    icon('download', 15) +
    'Save trace</button></footer></aside>';
  liveLab.scene = makeTraceView($('#trace-world'), tracePick);
  gInitialize();
  $('#live-query').oninput = (e) => {
    r.prompt = e.target.value;
    updateRunButton();
  };
  $('#live-query').onkeydown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!liveLab.abort) $('#live-run').click();
    }
  };
  if (id === 'agents') {
    $('#live-stock').oninput = (e) => (r.stock = e.target.valueAsNumber);
    $('#live-budget').oninput = (e) => (r.budget = e.target.valueAsNumber);
  }
  if (id === 'vision') {
    if (r.image) {
      $('#live-thumb').src = 'data:image/jpeg;base64,' + r.image;
      $('#live-thumb').hidden = false;
    }
    $('#live-image').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      r.image = null;
      updateRunButton();
      try {
        const bmp = await createImageBitmap(file);
        const scale = Math.min(1, 896 / Math.max(bmp.width, bmp.height));
        const cnv = document.createElement('canvas');
        cnv.width = Math.max(1, Math.round(bmp.width * scale));
        cnv.height = Math.max(1, Math.round(bmp.height * scale));
        const ctx = cnv.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, cnv.width, cnv.height);
        ctx.drawImage(bmp, 0, 0, cnv.width, cnv.height);
        bmp.close();
        const jpg = cnv.toDataURL('image/jpeg', 0.89);
        r.image = jpg.split(',')[1];
        if ($('#live-thumb')) {
          $('#live-thumb').src = jpg;
          $('#live-thumb').hidden = false;
        }
      } catch {
        toast('Select a readable PNG, JPEG or WebP image.');
      }
      updateRunButton();
    };
  }
  $('#live-slider').oninput = (e) => jumpLive(+e.target.value);
  $('#replay-rate').onchange = (e) => {
    e.target.parentElement.firstChild.nodeValue = e.target.selectedOptions[0].textContent;
  };
  $('#log-flow').onscroll = (e) => {
    const el = e.target;
    liveLab.scroll = el.scrollHeight - el.clientHeight - el.scrollTop < 55;
  };
  liveLab.scroll = true;
  paintLive();
  checkHost();
}
function updateRunButton() {
  const b = $('#live-run');
  if (!b) return;
  const r = runState(),
    busy = !!liveLab.abort;
  b.disabled = !busy && (!liveModelOK() || !r.prompt.trim() || (labState.id === 'vision' && !r.image));
  const loading = isPages && browserLab.status === 'loading';
  if (isPages && !busy) b.disabled = browserLab.status === 'cold' || !r.prompt.trim();
  const title = busy
    ? 'Stop'
    : loading
      ? 'Loading ' + Math.floor((browserLab.bytes / browserLab.size) * 100) + '%'
      : isPages && !liveModelOK()
        ? 'Load Granite'
        : liveLab.lens === 'compare'
          ? 'Run pair'
          : 'Run';
  if (b.dataset.label !== title) {
    b.innerHTML = icon(busy ? 'pause' : 'play', 16) + title;
    b.dataset.label = title;
  }
  b.classList.toggle('stopping', busy);
  for (const e of document.querySelectorAll('.console input,.console textarea,[data-do=live-example]'))
    e.disabled = busy;
}
function queueLive() {
  if (liveLab.animation) return;
  liveLab.animation = requestAnimationFrame(function next(t) {
    if (t - liveLab.lastDraw < (liveLab.lens === 'granite' ? 0 : 30) && liveLab.abort) {
      liveLab.animation = requestAnimationFrame(next);
      return;
    }
    liveLab.lastDraw = t;
    liveLab.animation = 0;
    paintLive();
  });
}
async function streamRun(body, control, take) {
  if (isPages) return webRun(body, control, take);
  let last;
  const res = await fetch('/api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-TokenScope': '1' },
    signal: control.signal,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error(await res.text());
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  while (!control.signal.aborted) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (pending + value).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (control.signal.aborted) break;
      last = (await take(line)) || last;
    }
  }
  if (!control.signal.aborted) {
    last = (await take(pending)) || last;
    if (!['done', 'error'].includes(last)) throw Error('Model connection closed early.');
  }
}
async function startLive() {
  if (isPages && !liveModelOK()) {
    webSetup(true);
    return;
  }
  if (liveLab.lens === 'compare' && liveLab.abort) return cancelPair();
  if (liveLab.abort) {
    stopLocalRun();
    paintLive();
    return;
  }
  const r = runState(),
    id = labState.id;
  if (
    id === 'agents' &&
    (!$('#live-stock').reportValidity() ||
      !$('#live-budget').reportValidity() ||
      !Number.isInteger(r.stock) ||
      !Number.isInteger(r.budget))
  )
    return toast('Use whole numbers for stock and call limit.');
  stopReplay();
  if (liveLab.lens === 'compare') return runPair();
  const control = new AbortController();
  liveLab.abort = control;
  liveLab.active = r;
  liveLab.scroll = true;
  Object.assign(r, { events: [], pos: -1, follow: true, start: performance.now(), run: r.run + 1 });
  const body = { topic: id, prompt: r.prompt, stock: r.stock, budget: r.budget, capture: id !== 'vision' };
  if (id === 'vision') body.image = r.image;
  paintLive();
  const take = async (line) => {
    if (typeof line === 'string' && !line.trim()) return;
    const event = typeof line === 'string' ? JSON.parse(line) : line;
    r.events.push(event);
    if (r.follow) r.pos = r.events.length - 1;
    // A burst of NDJSON may contain multiple token frames. In Layers mode,
    // present each measured frame, including its detail fetch, before
    // consuming the next one. A background tab must not stall generation.
    if (r.follow && event.tokens?.[0]?.frame && liveLab.lens === 'granite' && !document.hidden) {
      cancelAnimationFrame(liveLab.animation);
      liveLab.animation = 0;
      paintLive();
      await granite.pending;
      if (!document.hidden && !control.signal.aborted) {
        await new Promise((resolve) => {
          const timeout = setTimeout(resolve, 80);
          requestAnimationFrame(() => {
            clearTimeout(timeout);
            resolve();
          });
        });
      }
    } else queueLive();
    return event.event;
  };
  try {
    await streamRun(body, control, take);
  } catch (e) {
    if (!control.signal.aborted) {
      r.events.push({
        event: 'error',
        ms: Math.round(performance.now() - r.start),
        message: e.message || 'Server disconnected',
      });
      r.pos = r.events.length - 1;
    }
  } finally {
    if (liveLab.abort === control) {
      liveLab.abort = null;
      liveLab.active = null;
      paintLive();
    }
  }
}
function readTrace(r) {
  const f = {
    turns: [],
    history: [],
    index: r.pos,
    run: r.run,
    model: modelName(),
    ms: 0,
    calls: 0,
    completed: 0,
    evals: 0,
  };
  let t, call;
  for (let i = 0; i <= r.pos; i++) {
    const e = r.events[i];
    f.ms = e.ms;
    f.event = e;
    switch (e.event) {
      case 'start':
        f.started = e;
        break;
      case 'turn':
        t = { num: e.turn, purpose: e.purpose, index: i, text: '', tokens: [], calls: [] };
        f.turns.push(t);
        break;
      case 'context':
        t.context = e;
        break;
      case 'delta':
        t.text += e.text;
        for (const candidate of e.tokens) {
          const item = { ...candidate, turn: t.num, index: i };
          f.lastToken = item;
          t.tokens.push(item);
          f.history.push(item);
        }
        break;
      case 'usage':
        t.usage = e;
        f.evals += e.count;
        break;
      case 'review':
        t.review = e;
        break;
      case 'proposal':
        call = { ...e, phase: e.event, index: i };
        t.calls.push(call);
        f.calls++;
        break;
      case 'dispatch':
      case 'result':
      case 'rejected': {
        const expected = e.event === 'dispatch' ? 'proposal' : 'dispatch';
        const c = t.calls.find((v) => v.name === e.name && v.phase === expected) || call;
        if (c) {
          Object.assign(c, { phase: e.event, result: e.result, elapsed: e.elapsed_us, index: i });
          if (e.event === 'result') f.completed++;
        }
        break;
      }
      case 'done':
        f.inventory = e.inventory;
        f.done = e.reason === 'stop' ? 'Run ended' : e.reason === 'length' ? 'Length limit' : 'Call limit';
        break;
      case 'cancelled':
        f.done = 'Stopped';
        break;
      case 'error':
        f.error = e.message;
        f.done = 'Error';
        break;
    }
  }
  return f;
}
function renderObservation(c) {
  if (!c.result) return '';
  const r = c.result;
  if (r.tests) {
    const rows = r.tests
      .map(
        (t) =>
          '<span class="test-line ' +
          (Math.abs(t.actual - t.expected) < 1e-8 ? 'pass' : 'fail') +
          '"><span>n = ' +
          t.n +
          '</span><span>' +
          t.actual +
          '¢</span><span>' +
          (Math.abs(t.actual - t.expected) < 1e-8 ? 'Pass' : 'Expected ' + t.expected + '¢') +
          '</span></span>',
      )
      .join('');
    return (
      '<span class="test-summary">' + r.passed + ' of ' + r.total + ' expression tests passed</span>' + rows
    );
  }
  if (r.matches)
    return r.matches
      .map(
        (t) =>
          '<span class="match"><b>' +
          esc(t.id) +
          ' · ' +
          t.cosine.toFixed(3) +
          '</b>' +
          esc(t.text) +
          '</span>',
      )
      .join('');
  return '<code>' + esc(JSON.stringify(r, null, 2)) + '</code>';
}
function traceLog(f, r) {
  if (isPages && !f.started && !f.error && !liveModelOK())
    return (
      '<div class="live-empty">' +
      icon('layers', 26) +
      '<h3>Run Granite on this device</h3><p>Load IBM’s 2.1 GB model once to generate tokens and inspect the 40 layers. No account or installation needed.</p><p>Try Compare to disable a layer, head or neuron. Your prompts stay in this browser.</p><button class="link" data-do="web-setup">Model options ' +
      icon('right', 14) +
      '</button></div>'
    );
  if (!f.started && !f.error) {
    return (
      '<div class="live-empty">' +
      icon('systems', 28) +
      '<h3>' +
      (liveLab.abort ? 'Loading the model…' : 'Ready for a task') +
      '</h3><p>' +
      (liveLab.abort
        ? 'Waiting for the first event.'
        : 'Edit the task or run the example. Model output and tool results will appear here as they arrive.') +
      '</p><button class="link" data-do="live-info">About this view ' +
      icon('right', 14) +
      '</button></div>'
    );
  }
  let log = f.started
    ? '<details class="request"><summary>Task sent to ' +
      esc(modelName()) +
      '</summary><p>' +
      esc(f.started.prompt) +
      '</p><p>' +
      esc(f.started.instruction) +
      '</p><code>' +
      esc(f.started.tools.map((item) => item.function.name).join(' · ')) +
      '</code></details>'
    : '';
  for (const t of f.turns) {
    log +=
      '<article class="trace-step"><button data-do="trace-node" data-value="' +
      t.index +
      '"><i></i><b>' +
      pad(t.num) +
      '　' +
      esc(t.purpose) +
      '</b><small>' +
      t.tokens.length +
      (t.context ? ' pieces · Layers ↗' : ' pieces') +
      '</small></button>';
    if (t.text) log += '<div class="model-text">' + formatCompletion(t.text) + '</div>';
    if (!t.text && !t.calls.length)
      log +=
        '<pre class="partial">' +
        esc(t.tokens.map((x) => x.piece).join('') || 'Waiting for output…') +
        '</pre>';
    for (const c of t.calls) {
      log +=
        '<button class="tool-card ' +
        c.phase +
        '" data-do="trace-jump" data-value="' +
        c.index +
        '"><b>' +
        icon('flask', 14) +
        esc(c.name) +
        '</b><code>' +
        esc(JSON.stringify(c.args)) +
        '</code><small>' +
        { proposal: 'Model proposal', dispatch: 'Host check', result: 'Tool returned', rejected: 'Rejected' }[
          c.phase
        ] +
        (c.elapsed !== undefined ? ' · ' + (c.elapsed / 1000).toFixed(2) + ' ms' : '') +
        '</small>' +
        renderObservation(c) +
        '</button>';
    }
    if (t.review)
      log +=
        '<details class="host-review"><summary>Fresh check · Draft excluded</summary><p>' +
        esc(t.review.instruction) +
        '</p></details>';
    log += '</article>';
  }
  if (f.error) log += '<p class="problem">' + esc(f.error) + '</p>';
  if (f.inventory) {
    const { shelf, parcel, inspected } = f.inventory;
    log +=
      '<div class="audit ' +
      (parcel && inspected ? '' : 'warning') +
      '"><b>Host inventory</b><p>' +
      parcel +
      ' in parcel · ' +
      shelf +
      ' on shelf</p><small>' +
      (parcel ? (inspected ? 'Parcel count read back' : 'Parcel not checked') : 'No kits were packed') +
      '</small></div>';
  }
  if (f.done && f.started?.topic === 'coding') {
    const test = f.turns
      .flatMap((t) => t.calls)
      .filter((c) => c.name === 'test_price' && c.phase === 'result')
      .at(-1);
    log +=
      '<div class="audit ' +
      (test?.result.passed === 5 ? '' : 'warning') +
      '"><b>Host check</b><p>' +
      (test
        ? test.result.passed + ' of 5 tests passed on the submitted expression.'
        : 'No expression was tested.') +
      '</p><small>The final code block was not executed.</small></div>';
  }
  if (f.done && f.started?.topic === 'reasoning') {
    const calc = f.turns
      .flatMap((t) => t.calls)
      .filter((c) => c.name === 'calculate' && c.phase === 'result')
      .at(-1);
    log +=
      '<div class="audit"><b>Host check</b><p>' +
      (calc ? esc(calc.args.expression) + ' = ' + calc.result.value : 'No calculation returned.') +
      '</p><small>Check that the expression fits the question.</small></div>';
  }
  if (f.done)
    log +=
      '<div class="live-end">' +
      esc(f.done) +
      ' · ' +
      f.completed +
      ' returned / ' +
      f.calls +
      ' proposed</div>';
  return log;
}
function formatCompletion(text) {
  return text
    .split('```')
    .map((v, i) =>
      i % 2
        ? '<pre>' + esc(v.replace(/^\w+\n/, '')) + '</pre>'
        : esc(v).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>'),
    )
    .join('');
}
function paintLive() {
  if (!$('#live-run') || s.view !== 'systems') return;
  if (liveLab.lens === 'compare') {
    if (granite.world) gCleanup();
    updateRunButton();
    paintCompare();
    return;
  }
  if (compareUI) dropCompare();
  const r = runState(),
    f = readTrace(r),
    busy = !!liveLab.abort;
  const total = r.events.length,
    token = f.lastToken;
  updateRunButton();
  const online = liveModelOK();
  $('#local-badge').innerHTML =
    isPages && !online
      ? '<span class="counter">Browser inference</span>'
      : online
        ? '<span class="live"><i></i>' +
          (busy ? 'Streaming' : isPages ? (browserLab.cpu ? 'CPU' : 'WebGPU') : 'Local') +
          '</span>'
        : '<button data-do="live-retry" class="link">' +
          (liveLab.status === 'Checking' ? 'Checking…' : 'Retry connection') +
          '</button>';
  $('#live-metrics').innerHTML = [
    ['Turns', f.turns.length],
    ['Tool calls', f.calls],
    ['Pieces', f.history.length],
    ['Elapsed', (f.ms / 1000).toFixed(2) + 's'],
  ]
    .map(([k, v]) => '<div><small>' + k + '</small><strong>' + v + '</strong></div>')
    .join('');
  if (!gDisplay(f, r)) {
    const flow = $('#log-flow'),
      scrollTop = flow.scrollTop,
      open = flow.querySelector('details')?.open;
    flow.innerHTML = traceLog(f, r);
    if (open && flow.querySelector('details')) flow.querySelector('details').open = true;
    flow.scrollTop = liveLab.scroll ? flow.scrollHeight : scrollTop;
    const words = token
      ? token.top
          .map(
            ([v, lp]) =>
              '<span class="' +
              (v === token.piece ? 'chosen' : '') +
              '"><b>' +
              esc((v || '∅').replaceAll(' ', '␣').replaceAll('\n', '↵')) +
              '</b> ' +
              pct(Math.exp(lp)) +
              '</span>',
          )
          .join('')
      : '';
    $('#piece').innerHTML = token
      ? '<div class="decode"><small>Top candidates</small>' + words + '</div>'
      : '<small>' +
        (online
          ? labState.id === 'vision'
            ? 'Drag to orbit · Select a node to inspect'
            : 'Drag to orbit · Click or zoom into a Granite call'
          : isPages
            ? 'Granite 4.1 · Loads only when you choose'
            : liveLab.status === 'Checking'
              ? 'Checking local runtime…'
              : 'Model unavailable · Check your local Ollama models') +
        '</small>';
    liveLab.scene.show(f, liveLab.lens, (busy && r.follow) || !!liveLab.replay);
  }
  document.querySelectorAll('[data-do=trace-view]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.value === liveLab.lens);
    b.disabled = b.dataset.value === 'tokens' && !token && !total;
  });
  const e = f.event;
  const phase = e
    ? {
        turn: 'Model requested',
        start: 'Prompt sent',
        delta: e.text ? 'Model output' : 'Token emitted',
        usage: 'Turn complete',
        proposal: 'Tool proposed',
        dispatch: 'Checking call',
        result: 'Tool returned',
        rejected: 'Tool rejected',
        review: 'Independent check',
      }[e.event] || f.done
    : busy
      ? 'Connecting…'
      : 'Waiting for run';
  $('#live-phase').textContent =
    (liveLab.replay ? 'Replay · ' : '') +
    phase +
    (e?.name ? ' · ' + e.name : '') +
    (e?.turn ? ' · Turn ' + e.turn : '');
  $('#to-end').textContent = busy
    ? r.follow
      ? '● Following'
      : 'Jump to live'
    : total && r.pos < total - 1
      ? 'Jump to end'
      : '';
  $('#to-end').disabled = busy && r.follow;
  $('#position').textContent = r.pos + 1 + ' / ' + total;
  const slider = $('#live-slider');
  slider.max = Math.max(0, total - 1);
  slider.value = Math.max(0, r.pos);
  slider.disabled = !total;
  $('#export-run').disabled = !total;
  $('[data-do=live-prev]').disabled = r.pos <= 0;
  $('[data-do=live-next]').disabled = r.pos >= total - 1;
  const replay = $('[data-do=live-replay]');
  replay.disabled = total <= 1;
  replay.innerHTML = icon(liveLab.replay ? 'pause' : 'play');
  replay.setAttribute('aria-label', liveLab.replay ? 'Pause replay' : 'Replay this run');
  const strip = $('#event-strip'),
    w = strip.clientWidth * 2,
    h = strip.clientHeight * 2;
  if (!w) return;
  strip.width = w;
  strip.height = h;
  const ctx = strip.getContext('2d'),
    unit = w / Math.max(total, 1);
  if (!total) {
    ctx.fillStyle = '#2a3443';
    ctx.fillRect(0, h * 0.47, w, 3);
  }
  r.events.forEach((ev, i) => {
    const amp = ev.event === 'delta' ? 0.21 + 0.62 * Math.exp(ev.tokens[0]?.lp ?? 0) : 1;
    ctx.fillStyle =
      ev.event === 'result'
        ? '#63edc9'
        : ev.event === 'rejected'
          ? '#ff8d78'
          : ev.event === 'proposal' || ev.event === 'dispatch'
            ? '#ffc16c'
            : ev.event === 'delta'
              ? '#759efe'
              : '#b899ff';
    ctx.globalAlpha = i <= r.pos ? 0.92 : 0.27;
    ctx.fillRect(unit * i, h * (1 - amp) * 0.5, Math.max(1, unit - 2), h * amp);
  });
}
function jumpLive(pos, resume = false) {
  stopReplay();
  const r = runState();
  r.pos = Math.min(r.events.length - 1, Math.max(0, pos));
  r.follow = resume;
  liveLab.scroll = true;
  paintLive();
}
function toggleReplay() {
  const r = runState();
  if (liveLab.replay) {
    stopReplay();
    paintLive();
    return;
  }
  if (r.events.length < 2) return;
  if (r.pos >= r.events.length - 1 || r.follow) r.pos = 0;
  r.follow = false;
  liveLab.scroll = true;
  let at = performance.now(),
    virtual = r.events[r.pos].ms;
  liveLab.replay = setInterval(() => {
    const t = performance.now();
    virtual += (t - at) * Number($('#replay-rate').value);
    at = t;
    while (r.pos < r.events.length - 1 && r.events[r.pos + 1].ms <= virtual) r.pos++;
    if (r.pos >= r.events.length - 1) {
      stopReplay();
      r.follow = true;
    }
    paintLive();
  }, 33);
  paintLive();
}
function liveKey(k) {
  if (liveLab.lens === 'compare') return compareKey(k);
  const r = runState();
  if (liveLab.lens === 'granite') {
    if (k === 'escape') {
      if (granite.solo) gPick('layer', granite.layer);
      else if (granite.deep) gPick('stack');
      else actions['trace-view']('route');
      return true;
    }
    if (k === 'arrowleft' || k === 'arrowright') {
      gStepToken(k === 'arrowleft' ? -1 : 1);
      return true;
    }
    if (k === 'arrowup' || k === 'arrowdown') {
      gPick('select', granite.layer + (k === 'arrowup' ? -1 : 1));
      return true;
    }
  }
  if (k === 'escape') {
    if (liveLab.abort) {
      stopLocalRun();
      paintLive();
    } else setView('model');
  } else if (k === ' ') toggleReplay();
  else if (k === 'arrowleft' || k === 'arrowright') jumpLive(r.pos + (k === 'arrowleft' ? -1 : 1));
  else if (k === 'home' || k === 'end') jumpLive(k === 'home' ? 0 : Infinity, k === 'end');
  else return false;
  return true;
}
Object.assign(actions, {
  'live-topic': selectLiveTopic,
  'live-run': startLive,
  'live-retry': checkHost,
  'live-info': liveInfo,
  'live-example': () => {
    const r = runState();
    r.prompt = liveExamples[labState.id];
    $('#live-query').value = r.prompt;
    if (compareUI) updateEditor(compareUI);
    updateRunButton();
  },
  'live-fit': () => (compareUI ? compareCamera('home') : (granite.world || liveLab.scene).home()),
  'live-minus': () => (compareUI ? compareCamera('zoom', 0.85) : (granite.world || liveLab.scene).zoom(0.85)),
  'live-plus': () => (compareUI ? compareCamera('zoom', 1.18) : (granite.world || liveLab.scene).zoom(1.18)),
  'trace-view': (mode) => {
    if (mode === liveLab.lens) return;
    if (mode === 'compare') return openCompare();
    if (compareUI) {
      if (liveLab.abort) return toast('Stop the pair before switching views.');
      dropCompare();
    }
    if (mode === 'granite') return openGranite();
    liveLab.lens = mode;
    liveHash();
    paintLive();
  },
  'trace-jump': (i) => jumpLive(i),
  'trace-node': tracePick,
  'live-prev': () => (granite.world ? gStepToken(-1) : jumpLive(runState().pos - 1)),
  'live-next': () => (granite.world ? gStepToken(1) : jumpLive(runState().pos + 1)),
  'live-end': () => jumpLive(Infinity, true),
  'live-replay': toggleReplay,
  'live-save': () => {
    if (compareUI) return saveComparison();
    const blob = new Blob(
      [
        JSON.stringify(
          { schema: 'tokenscope-events-v2', events: runState().events },
          (k, v) =>
            k === 'key' && typeof v === 'string' && /^[a-f0-9]{32}-[0-9]+-[0-9]+$/.test(v) ? undefined : v,
          2,
        ),
      ],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = 'tokenscope-' + labState.id + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  },
});
