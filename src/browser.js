// On a static site Granite is an opt-in download. All inference, including
// intervention runs and tool handling, happens inside a dedicated worker.
const browserLab = {
  worker: null,
  status: 'cold',
  gpu: false,
  cpu: false,
  available: 0,
  total: 126,
  bytes: 0,
  size: 2099501664,
  requests: new Map(),
  seq: 0,
  job: null,
  error: '',
  resume: null,
  reading: '',
};
const isPages = /^https?:$/.test(location.protocol) && !isLiveHost;
let lessonOnly = false;
const usingGranite = () => isLiveHost || (isPages && !lessonOnly);
function redrawBrowser() {
  if (!isPages || !$('#live-run')) return;
  paintLive();
  const b = browserLab,
    pill = $('#browser-state');
  if (pill) {
    const saved = b.available === b.total;
    const progress = b.status === 'loading' ? Math.floor((b.bytes / b.size) * 100) : 0;
    pill.classList.toggle('gpu-ready', b.status === 'ready');
    pill.classList.toggle('gpu-error', b.status === 'error');
    pill.textContent =
      b.status === 'ready'
        ? (b.cpu ? 'CPU' : 'WebGPU') + ' · ' + (b.reading || 'On device')
        : b.status === 'error'
          ? 'Load failed · Retry'
          : b.status === 'loading'
            ? 'Loading ' + progress + '%'
            : b.status === 'cold'
              ? 'Checking device…'
              : (b.cpu ? 'CPU' : 'WebGPU') + ' · ' + (saved ? 'Cached' : '2.1 GB');
    pill.disabled = !!liveLab.abort;
  }
}
function loadProgress() {
  const b = browserLab;
  for (const el of [$('#web-progress'), $('#web-load')]) {
    if (!el) continue;
    el.hidden = b.status !== 'loading';
    if (el.tagName === 'PROGRESS') el.value = b.bytes / b.size;
    else
      el.textContent =
        (b.bytes / 1e6).toFixed(0) + ' / 2,100 MB · ' + Math.floor((100 * b.bytes) / b.size) + '%';
  }
  redrawBrowser();
}
function disposeBrowser() {
  const b = browserLab;
  b.worker?.terminate();
  b.worker = null;
  for (const r of b.requests.values()) r.reject(Error('Granite unloaded.'));
  b.requests.clear();
  if (b.job) b.job.reject(Error('Granite unloaded.'));
  b.job = null;
  b.reading = '';
  b.resume = null;
  b.bytes = 0;
  b.status = 'cold';
}
function modelError(message) {
  const b = browserLab;
  disposeBrowser();
  b.status = 'error';
  b.error = message;
  if ($('#live-run')) webSetup(false);
  redrawBrowser();
}
function connectBrowser() {
  const b = browserLab;
  if (b.worker) return;
  let worker;
  try {
    worker = b.worker = new Worker(new URL('./web/worker.js', document.baseURI));
  } catch (e) {
    modelError(e.message);
    return;
  }
  worker.onerror = (e) => modelError(e.message || 'Unable to load the Granite worker.');
  worker.onmessage = ({ data: d }) => {
    if (worker !== b.worker) return;
    switch (d.type) {
      case 'available':
        b.gpu = d.gpu;
        b.cpu = !d.gpu;
        b.available = d.available;
        b.total = d.total;
        b.status = 'available';
        if ($('#web-setup') && modal.open) webSetup(!!b.resume);
        redrawBrowser();
        return;
      case 'loading':
        b.bytes = d.bytes;
        loadProgress();
        return;
      case 'cleared':
        b.available = 0;
        b.status = 'available';
        webSetup(false);
        redrawBrowser();
        return;
      case 'ready': {
        b.status = 'ready';
        b.error = '';
        const resume = b.resume;
        b.resume = null;
        if ($('#web-setup') && modal.open) modal.close();
        redrawBrowser();
        if (
          resume &&
          $('#live-run') &&
          labState.id === resume.topic &&
          liveLab.lens === resume.lens &&
          runState().prompt === resume.prompt &&
          JSON.stringify(pairState().draft) === resume.edits
        )
          startLive();
        else toast('Granite loaded · ' + (b.cpu ? 'CPU' : 'WebGPU'));
        return;
      }
    }
    if (d.type === 'failure' && (d.source === 'load' || d.source === 'check' || d.source === 'clear')) {
      modelError(d.message);
      return;
    }
    if (b.requests.has(d.id)) {
      const entry = b.requests.get(d.id);
      b.requests.delete(d.id);
      if (d.type === 'frame') entry.resolve(d.layer);
      else entry.reject(Error(d.message));
      return;
    }
    const job = b.job;
    if (!job || job.id !== d.id) return;
    if (d.type === 'progress') {
      b.reading = d.message;
      const pill = $('#browser-state');
      if (pill) pill.textContent = d.message;
      return;
    }
    if (d.type === 'event') {
      if (b.reading && d.data.event === 'delta') {
        b.reading = '';
        const pill = $('#browser-state');
        if (pill) pill.textContent = b.cpu ? 'CPU · On device' : 'WebGPU · On device';
      }
      job.queue = job.queue.then(() => (job.signal.aborted ? undefined : job.take(d.data))).catch(job.reject);
    } else {
      b.job = null;
      b.reading = '';
      job.queue.then(() => (d.type === 'failure' ? job.reject(Error(d.message)) : job.resolve()));
    }
  };
  worker.postMessage({ type: 'check' });
}
function webSetup(run = false) {
  const b = browserLab,
    loading = b.status === 'loading',
    ready = b.status === 'ready',
    cached = b.available === b.total;
  if (!loading)
    b.resume = run
      ? {
          topic: labState.id,
          lens: liveLab.lens,
          prompt: runState().prompt,
          edits: JSON.stringify(pairState().draft),
        }
      : null;
  const action = run ? (liveLab.lens === 'compare' ? ' & run pair' : ' & run') : '';
  const err = b.error ? '<p class="problem">' + esc(b.error) + '</p>' : '';
  dialog(
    'Granite in your browser',
    '<div id="web-setup"><div class="web-model"><div>' +
      icon('layers', 20) +
      '<strong>Granite 4.1 3B</strong></div><code>Q4_K_M</code></div>' +
      err +
      '<p>Prompts, tool calls and activations stay on this device. The model needs several GB of free memory. The lightweight TinyStories viewer remains available without loading Granite.</p>' +
      (ready
        ? '<p>Running on ' +
          (b.cpu ? 'the CPU using WebAssembly' : 'WebGPU') +
          '. Unloading releases memory and expires full layer details. The cache can be cleared separately.</p><button class="outline" data-do="web-unload">Unload model</button>'
        : loading
          ? '<p>Checking each part against IBM’s checkpoint as it loads. Close this panel to keep loading in the background.</p><progress id="web-progress" max="1"></progress><p id="web-load"></p><button class="outline" data-do="web-unload">Cancel loading</button>'
          : b.status === 'cold'
            ? '<p>Checking browser support…</p>'
            : '<p>' +
              (cached
                ? 'The checkpoint is in the browser cache. Missing or invalid parts will be fetched again.'
                : 'The browser downloads the <a href="https://huggingface.co/ibm-granite/granite-4.1-3b-GGUF" target="_blank" rel="noopener">2.1 GB model from IBM on Hugging Face</a>. Verified parts are cached when storage permits.' +
                  (b.available ? ' ' + b.available + ' of ' + b.total + ' parts already cached.' : '')) +
              '</p>' +
              '<label class="web-device">Compute <select id="web-backend"><option value="gpu" ' +
              (!b.gpu ? 'disabled' : '') +
              '>WebGPU</option><option value="cpu">WebAssembly · slower CPU</option></select></label>' +
              '<p id="web-speed"></p><button class="primary" data-do="web-download">' +
              (!b.worker
                ? 'Retry device check'
                : (cached ? 'Load cached model' : b.available ? 'Resume download' : 'Download 2.1 GB') +
                  action) +
              '</button>' +
              '<label class="web-file">Choose the matching GGUF instead<input id="web-file" type="file" accept=".gguf"></label>') +
      (!ready && !loading && b.available
        ? '<button class="link" data-do="web-clear">Clear cached model</button>'
        : '') +
      '</div>',
  );
  if ($('#web-file')) {
    $('#web-file').onchange = (e) => {
      if (e.target.files[0]) beginBrowser(e.target.files[0]);
    };
    const el = $('#web-backend');
    el.value = b.cpu ? 'cpu' : 'gpu';
    el.onchange = () => {
      b.cpu = el.value === 'cpu';
      $('#web-speed').textContent = b.cpu
        ? 'CPU inference can take several minutes. Start with a short prompt.'
        : 'The browser will use your graphics processor.';
    };
    el.onchange();
  }
  if (loading) loadProgress();
}
function beginBrowser(file = null) {
  const b = browserLab;
  if (!b.worker) {
    b.error = '';
    b.status = 'cold';
    connectBrowser();
    webSetup(!!b.resume);
    return;
  }
  b.error = '';
  b.bytes = 0;
  b.status = 'loading';
  webSetup();
  b.worker.postMessage({ type: 'load', file, cpu: b.cpu });
}
function webRun(body, controller, take) {
  return new Promise((resolve, reject) => {
    const b = browserLab,
      id = ++b.seq,
      signal = controller.signal;
    if (b.status !== 'ready' || !b.worker || b.job) {
      reject(Error('Load Granite before starting a run.'));
      return;
    }
    const cancel = () => {
      if (b.job?.id === id) {
        b.worker.postMessage({ type: 'cancel', id });
        b.job = null;
        b.reading = '';
        resolve();
      }
    };
    signal.addEventListener('abort', cancel, { once: true });
    b.job = {
      id,
      take,
      signal,
      queue: Promise.resolve(),
      resolve: () => {
        signal.removeEventListener('abort', cancel);
        resolve();
      },
      reject,
    };
    b.worker.postMessage({ type: 'run', body, id });
  });
}
function webLayer(key, signal) {
  const b = browserLab;
  return new Promise((resolve, reject) => {
    if (!b.worker || b.status !== 'ready')
      return reject(Error('Reload and run Granite again for full layer details.'));
    const [frame, layer] = key.split('/'),
      id = ++b.seq;
    const abort = () => {
      b.requests.delete(id);
      reject(Error('Frame request cancelled'));
    };
    signal.addEventListener('abort', abort, { once: true });
    b.requests.set(id, {
      resolve: (buffer) => {
        signal.removeEventListener('abort', abort);
        resolve(buffer);
      },
      reject,
    });
    b.worker.postMessage({ type: 'frame', id, key: frame, layer: Number(layer) });
  });
}
Object.assign(actions, {
  'web-download': () => beginBrowser(),
  'web-setup': () => webSetup(false),
  'web-unload': () => {
    disposeBrowser();
    modal.close();
    connectBrowser();
    redrawBrowser();
  },
  'web-clear': () => browserLab.worker?.postMessage({ type: 'clear' }),
});
if (isPages) {
  document.body.classList.add('pages-site');
  const tab = $('nav [data-value=systems]');
  tab.innerHTML = icon('layers', 16) + 'Granite';
  tab.insertAdjacentHTML(
    'afterend',
    '<button data-do="view" data-value="lessons">' + icon('book', 16) + 'Lessons</button>',
  );
  liveDescriptions.retrieval = 'Granite can search four example policies by word overlap in your browser.';
  $('nav [data-value=model]').innerHTML = icon('cube') + 'TinyStories';
}
