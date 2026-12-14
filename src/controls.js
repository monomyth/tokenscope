let timer;
function stop() {
  clearTimeout(timer);
  if (s.playing) {
    s.playing = false;
    scene.play(false);
    renderTransport();
  }
}
function animateStep() {
  if (!s.playing) return;
  if (s.open && s.op === 6) {
    stop();
    return;
  }
  move(1);
  if (s.playing) timer = setTimeout(animateStep, 1200 / s.speed);
}
function play() {
  if (s.playing) {
    stop();
    return;
  }
  if (s.open && s.op === 6) {
    s.op = 0;
    render();
  }
  s.playing = true;
  scene.play(true, 900 / s.speed);
  renderTransport();
  timer = setTimeout(animateStep, 900 / s.speed);
}
function syncView() {
  if (s.view !== 'model' || s.lens !== 'flow') {
    s.stage = s.layer + 1;
    s.open = false;
  } else if (s.stage >= 1 && s.stage <= 5) s.layer = s.stage - 1;
}
function chooseStage(i) {
  if (s.open) s.op = i;
  else s.stage = i;
  syncView();
  render();
}
function chooseHead(h) {
  setFollow(false);
  stopOrbit();
  s.head = h;
  s.lens = 'heads';
  s.open = false;
  s.stage = s.layer + 1;
  render();
}
function analysisCopyForHead() {
  const a = block().attention[s.head],
    j = a.indexOf(Math.max(...a));
  return (
    '“' +
    word(s.tokens[j]) +
    '” receives ' +
    pct(a[j]) +
    ' of this head’s attention. ' +
    (s.muted.has(s.layer * 8 + s.head)
      ? 'This head is muted.'
      : 'Mute it to measure the change in the prediction.')
  );
}
function goLayer(n) {
  s.stage = n;
  s.layer = n - 1;
  render();
}
function setLens(name) {
  setFollow(false);
  s.lens = name;
  s.open = false;
  if (name !== 'flow') s.stage = s.layer + 1;
  if (scene.orbit && name !== 'flow') stopOrbit();
  render();
}
function setFollow(on) {
  if (s.follow === on) return;
  s.follow = on;
  if (on) stopOrbit();
  scene.follow?.(on);
  renderTransport();
}
function stopOrbit() {
  const b = $('[data-do=orbit]');
  if (b.getAttribute('aria-pressed') === 'true') {
    scene.orbit();
    b.setAttribute('aria-pressed', false);
  }
}
function chooseNode(i) {
  s.lens = 'flow';
  if (s.open) {
    chooseStage(i);
    return;
  }
  if (i === 0 || i === 6) {
    chooseStage(i);
    if (i === 6) mathDialog('read');
    else vectorDialog();
    return;
  }
  s.stage = i;
  s.layer = i - 1;
  s.open = true;
  s.op = 0;
  s.step = 'Stage';
  stopOrbit();
  render();
}
function setPosition(pos) {
  s.pos = Math.max(0, Math.min(s.tokens.length - 1, pos));
  render();
}
function move(dir) {
  if (s.lens !== 'flow') {
    goLayer(Math.max(1, Math.min(5, s.stage + dir)));
    return;
  }
  if (s.open) {
    chooseStage(Math.max(0, Math.min(6, s.op + dir)));
    return;
  }
  if (s.step === 'Token' || s.view !== 'model') {
    if (dir > 0 && s.pos === s.tokens.length - 1) append(s.best[0]);
    else setPosition(s.pos + dir);
    return;
  }
  if (dir > 0 && s.stage === 6) {
    if (s.pos === s.tokens.length - 1) append(s.best[0]);
    else {
      s.stage = 0;
      setPosition(s.pos + 1);
    }
  } else if (dir < 0 && s.stage === 0) {
    if (s.pos > 0) {
      s.stage = 6;
      setPosition(s.pos - 1);
    }
  } else chooseStage(s.stage + dir);
}
function setView(view) {
  if (s.view === 'systems') {
    if (usingGranite()) leaveLive();
    stopSystems();
    labState.arm?.dispose();
    labState.arm = null;
    $('#systems').replaceChildren();
  }
  if (isPages) {
    lessonOnly = view === 'lessons';
    if (lessonOnly) view = 'systems';
    if (!lessonOnly && view === 'systems' && labState.id === 'vision') labState.id = 'agents';
  }
  if (view !== 'model') {
    stopOrbit();
    setFollow(false);
  }
  if (s.focus) focusMode();
  s.view = view;
  if (isLiveHost || isPages)
    history.replaceState(
      null,
      '',
      view === 'systems' ? (lessonOnly ? '#lessons/' : '#systems/') + labState.id : '#' + view,
    );
  if (view !== 'model') s.lens = 'flow';
  if (view !== 'model') s.open = false;
  syncView();
  render();
}
function focusMode() {
  s.focus = !s.focus;
  document.body.classList.toggle('focus', s.focus);
  const b = $('[data-do=focus]');
  b.innerHTML = icon(s.focus ? 'shrink' : 'expand');
  b.title = s.focus ? 'Exit focus mode (F)' : 'Focus mode (F)';
  b.setAttribute('aria-label', b.title);
}
function leave() {
  stop();
  if (s.open) {
    s.open = false;
    render();
  } else if (s.lens !== 'flow') setLens('flow');
  else if (s.focus) focusMode();
  else if (s.view !== 'model') setView('model');
}
function setMuted(id, only = false) {
  if (only) s.muted.clear();
  if (id !== null) {
    if (s.muted.has(id)) s.muted.delete(id);
    else s.muted.add(id);
    if (s.view === 'lab') {
      s.layer = id >> 3;
      s.head = id % 8;
      syncView();
    }
  }
  s.history = s.muted.size ? model.run(s.tokens, s.muted, s.baseline) : s.baseline;
  render();
}
function demo(lab) {
  modal.close();
  s.muted.clear();
  s.temperature = 1;
  s.step = 'Stage';
  s.speed = 1;
  s.lens = 'flow';
  s.layer = 0;
  s.head = 3;
  s.branch = null;
  loadPrompt(examples[0]);
  setView(lab ? 'lab' : 'model');
  if (lab) setMuted(3);
  else play();
}
const actions = {
  view: setView,
  'reset-camera': () => {
    stopOrbit();
    setFollow(false);
    scene.reset();
  },
  follow: () => setFollow(!s.follow),
  orbit: () => {
    setFollow(false);
    $('[data-do=orbit]').setAttribute('aria-pressed', scene.orbit());
  },
  lens: setLens,
  'go-layer': goLayer,
  'choose-head': chooseHead,
  'weight-row': (v) => mathDialog(v),
  zoom: (v) => scene.zoom(v),
  focus: focusMode,
  labels: () => {
    const on = scene.labels();
    $('[data-do=labels]').setAttribute('aria-pressed', on);
  },
  'select-node': chooseNode,
  stage: chooseStage,
  unfold: () => chooseNode(s.stage),
  fold: leave,
  token: setPosition,
  position: (v) => setPosition(s.pos + v),
  move,
  play,
  restart: () => chooseStage(0),
  append,
  undo,
  close: () => modal.close(),
  about: () => {
    if (s.view === 'systems' && usingGranite()) {
      liveInfo();
      return;
    }
    if (s.view === 'systems') stopSystems();
    about();
  },
  guide: () => (s.view === 'systems' ? sysHelp() : guide()),
  keys: () => {
    if (s.view === 'systems' && usingGranite()) {
      liveInfo();
      return;
    }
    if (s.view === 'systems') stopSystems();
    shortcuts();
  },
  edit: editPrompt,
  examples: showExamples,
  example: (v) => {
    modal.close();
    s.branch = null;
    loadPrompt(examples[v]);
    syncView();
    render();
  },
  values: () => vectorDialog(),
  coord: (v) => vectorDialog(v),
  csv: exportCsv,
  math: () => mathDialog(),
  trace: () => traceCandidate(),
  jump: (i) => {
    modal.close();
    s.open = false;
    s.view = 'model';
    s.lens = 'flow';
    chooseStage(i);
  },
  temperature,
  'reset-temp': () => {
    $('#temperature').value = '1';
    $('#temperature').oninput();
  },
  mute: (v) => setMuted(v),
  restore: () => setMuted(null, true),
  isolate: (v) => setMuted(v, true),
  demo,
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]');
  if (!b || b.disabled) return;
  const { do: action, value } = b.dataset;
  const keyboard = e.detail === 0;
  const selector = keyboard
    ? 'button[data-do="' + action + '"]' + (value === undefined ? '' : '[data-value="' + value + '"]')
    : '';
  if (!['play', 'zoom', 'reset-camera', 'labels', 'focus', 'follow', 'orbit'].includes(action)) stop();
  actions[action](value !== undefined && value !== '' && !isNaN(value) ? Number(value) : value);
  if (keyboard && !b.isConnected)
    (modal.open ? modal : document).querySelector(selector)?.focus({ preventScroll: true });
});
modal.addEventListener('click', (e) => {
  const r = modal.getBoundingClientRect();
  if (
    e.target === modal &&
    (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
  )
    modal.close();
});
document.addEventListener('change', (e) => {
  const el = e.target;
  switch (el.id) {
    case 'speed':
      s.speed = Number(el.value);
      renderTransport();
      break;
    case 'step-size':
      stop();
      s.step = el.value;
      if (s.step === 'Token') s.open = false;
      render();
      break;
    case 'scene-layer':
      goLayer(+el.value);
      break;
    case 'scene-head':
      chooseHead(+el.value);
      break;
    case 'layer':
      s.layer = Number(el.value);
      syncView();
      render();
      break;
    case 'head':
      s.head = Number(el.value);
      render();
      break;
    case 'candidate':
      traceCandidate(Number(el.value));
      break;
    case 'projection':
      mathDialog(el.value);
      break;
    case 'matrix-row':
      mathDialog($('#projection').value, Number(el.value));
      break;
    default:
      return;
  }
  $('#' + el.id)?.focus({ preventScroll: true });
});
document.addEventListener('keydown', (e) => {
  if (modal.open) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && $('#new-prompt')) $('#new-prompt').requestSubmit();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input, select, textarea')) return;
  const k = e.key.toLowerCase();
  if (s.view === 'systems') {
    if (e.target.closest('button') && k === ' ') return;
    systemKey(e, k);
    return;
  }
  if (e.target.closest('button') && (k === 'enter' || k === ' ')) return;
  const onModel = s.view === 'model';
  if (k === 'escape') leave();
  else if (k === '?') shortcuts();
  else if (k === 'e') editPrompt();
  else if (k === 'arrowright' || k === 'arrowleft') {
    stop();
    const dir = k === 'arrowright' ? 1 : -1;
    if (e.shiftKey || !onModel) setPosition(s.pos + dir);
    else move(dir);
  } else if (onModel) {
    if (k === ' ' && s.lens !== 'flow') setLens('flow');
    else if (k === ' ') play();
    else if (k === 'r') actions['reset-camera']();
    else if (k === 'l') actions.labels();
    else if (k === 'f') focusMode();
    else if (k === '+' || k === '=') scene.zoom(1);
    else if (k === '-') scene.zoom(-1);
    else if (k === 'home' || k === 'end') {
      stop();
      if (s.lens === 'flow') chooseStage(k === 'home' ? 0 : 6);
      else goLayer(k === 'home' ? 1 : 5);
    } else if (k === 'enter') {
      stop();
      if (s.open) vectorDialog();
      else chooseNode(s.stage);
    } else return;
  } else return;
  e.preventDefault();
});
