const systemTopics = {
  reasoning: 'Reasoning',
  agents: 'Agents',
  coding: 'Coding',
  tools: 'Tool use',
  robotics: 'Robotics',
  retrieval: 'Retrieval',
  vision: 'Vision',
  training: 'Training',
};
const labState = {
  id: isPages ? 'agents' : 'reasoning',
  settings: {},
  pos: 0,
  run: null,
  playing: false,
  timer: null,
  arm: null,
};
const systemConfig = () => (labState.settings[labState.id] ??= { choice: 0, alt: 0 });
function stopSystems() {
  clearTimeout(labState.timer);
  labState.playing = false;
  if ($('#lab-player')) $('#lab-player').innerHTML = labPlayer();
}
function systemKey(e, k) {
  if (usingGranite()) {
    if (liveKey(k)) e.preventDefault();
    return;
  }
  if (k === 'escape') setView('model');
  else if (k === 'arrowright' || k === 'arrowleft') {
    stopSystems();
    systemMove(k === 'arrowright' ? 1 : -1);
  } else if (k === ' ') systemPlay();
  else if (k === 'home' || k === 'end') {
    stopSystems();
    showStep(k === 'home' ? 0 : labState.run.steps.length - 1);
  } else return;
  e.preventDefault();
}
function systemMove(dir) {
  showStep(Math.min(labState.run.steps.length - 1, Math.max(0, labState.pos + dir)));
}
function systemPlay() {
  if (labState.playing) {
    stopSystems();
    return;
  }
  labState.playing = true;
  const last = labState.run.steps.length - 1;
  if (labState.pos === last) showStep(0);
  $('#lab-player').innerHTML = labPlayer();
  function tick() {
    if (!labState.playing) return;
    systemMove(1);
    if (labState.pos === last) {
      stopSystems();
      return;
    }
    labState.timer = setTimeout(tick, labState.id === 'vision' ? 960 : 2450);
  }
  labState.timer = setTimeout(tick, 1100);
}
function labPlayer() {
  const l = labState,
    n = l.run.steps.length;
  return (
    '<div class="player">' +
    button('sys-first', 'reset', 'Restart', '', 'ghost') +
    button('sys-move', 'prev', 'Previous step', -1, 'ghost', !l.pos) +
    button('sys-play', l.playing ? 'pause' : 'play', l.playing ? 'Pause' : 'Play', '', 'primary play') +
    button('sys-move', 'next', 'Next step', 1, 'ghost', l.pos === n - 1) +
    '</div><div class="lab-ticks">' +
    l.run.steps
      .map(
        (item, i) =>
          '<button data-do="sys-step" data-value="' +
          i +
          '" aria-label="' +
          esc(item.name) +
          '" title="' +
          esc(item.name) +
          '" class="' +
          (i < l.pos ? 'visited' : i === l.pos ? 'active' : '') +
          '"></button>',
      )
      .join('') +
    '</div><code>' +
    pad(l.pos + 1) +
    ' / ' +
    pad(n) +
    '</code>'
  );
}
function labChoice(items, key) {
  if (!items.length) return '';
  return (
    '<div class="lab-switch">' +
    items
      .map(
        (n, i) =>
          '<button data-do="sys-' +
          key +
          '" data-value="' +
          i +
          '" aria-pressed="' +
          (systemConfig()[key] === i) +
          '">' +
          esc(n) +
          '</button>',
      )
      .join('') +
    '</div>'
  );
}
function renderSystems() {
  if (usingGranite()) {
    renderLive();
    return;
  }
  const l = labState;
  stopSystems();
  if (l.arm) {
    l.arm.dispose();
    l.arm = null;
  }
  const id = l.id;
  const run = (l.run = lessonRun(id, systemConfig()));
  l.pos = Math.min(l.pos, run.steps.length - 1);
  const isRobot = id === 'robotics';
  $('#systems').innerHTML =
    '<section class="workspace systems-work"><div class="topic-tabs">' +
    Object.entries(systemTopics)
      .map(
        ([key, title]) =>
          '<button data-do="topic" data-value="' +
          key +
          '" aria-pressed="' +
          (id === key) +
          '">' +
          title +
          '</button>',
      )
      .join('') +
    '</div>' +
    '<div class="offline-note">Offline example · No model connected ' +
    (location.protocol === 'file:'
      ? '<a href="' + liveOrigin + '/#systems/' + id + '">Open live Systems ↗</a>'
      : '<a href="#systems/agents/compare">Explore Granite ↗</a>') +
    '</div>' +
    '<div class="lesson-intro"><div class="eyebrow">' +
    run.type +
    '</div><h1>' +
    run.title +
    '</h1><p>' +
    run.question +
    '</p></div>' +
    '<div class="lesson-options">' +
    labChoice(run.choices, 'choice') +
    labChoice(run.extras, 'alt') +
    '</div>' +
    '<div class="sys-viz ' +
    id +
    '">' +
    (isRobot
      ? '<canvas id="arm-scene" aria-label="Drag to orbit the simulated robot arm"></canvas><button class="square" id="arm-fit" aria-label="Reset robot view" data-do="arm-fit">' +
        icon('fit') +
        '</button>'
      : '') +
    '<div id="diagram"></div></div><div id="lab-player"></div></section>' +
    '<aside class="lesson-notes"><div class="panel-head"><h2>' +
    icon('systems', 19) +
    'Step inspector</h2><button data-do="sys-help" class="link">About ' +
    icon('info', 15) +
    '</button></div>' +
    '<div id="step-notes" aria-live="polite"></div><section class="try"><h3>Try it</h3><p>' +
    run.exercise +
    '</p><div id="sys-custom"></div></section>' +
    '<section class="relate"><h3>Where AI fits</h3><p>' +
    run.connection +
    '</p></section></aside>';
  if (isRobot) l.arm = robotScene($('#arm-scene'));
  if (id === 'tools' || id === 'retrieval') {
    const key = id === 'tools' ? 'json' : 'query';
    const val = run.steps[0].draw[key === 'json' ? 'text' : 'query'];
    $('#sys-custom').innerHTML =
      '<form><label for="sys-entry">' +
      (key === 'json' ? 'Arguments' : 'Search query') +
      '</label><textarea id="sys-entry" rows="' +
      (key === 'json' ? 3 : 2) +
      '" maxlength="600" spellcheck="false">' +
      esc(val) +
      '</textarea><button type="submit" class="outline">' +
      (key === 'json' ? 'Run tool' : 'Search passages') +
      icon('arrow', 15) +
      '</button></form>';
    $('#sys-custom form').onsubmit = (e) => {
      e.preventDefault();
      stopSystems();
      const cfg = systemConfig();
      cfg[key] = $('#sys-entry').value;
      l.run = lessonRun(id, cfg);
      showStep(l.run.steps.length - 1);
      document
        .querySelectorAll('[data-do=sys-choice]')
        .forEach((el) => el.setAttribute('aria-pressed', 'false'));
      if (innerWidth < 900) $('#diagram').scrollIntoView({ block: 'center' });
    };
    if (systemConfig()[key] !== undefined)
      document
        .querySelectorAll('[data-do=sys-choice]')
        .forEach((el) => el.setAttribute('aria-pressed', 'false'));
  }
  showStep(l.pos, false);
}
function showStep(i, smooth = true) {
  const l = labState,
    step = l.run.steps[i];
  if (!step) return;
  const was = l.pos;
  l.pos = i;
  $('#step-notes').innerHTML =
    '<section><div class="eyebrow gain">Step ' +
    pad(i + 1) +
    '</div><h2>' +
    esc(step.name) +
    '</h2><p>' +
    esc(step.why) +
    '</p><dl>' +
    Object.entries(step.values)
      .map(([k, v]) => '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>')
      .join('') +
    '</dl></section>';
  $('#lab-player').innerHTML = labPlayer();
  if (l.id === 'robotics' && l.arm) {
    l.arm.change(step.draw, smooth && Math.abs(i - was) === 1);
    $('#diagram').innerHTML = '<span class="arm-note">Drag to orbit　·　Scroll to zoom</span>';
  } else $('#diagram').innerHTML = drawLesson(l.id, step.draw);
}
function sysHelp() {
  if (usingGranite()) {
    liveInfo();
    return;
  }
  stopSystems();
  dialog(
    'Systems lab',
    '<p>Each lesson runs a small, inspectable example locally. The steps come from the algorithms in this viewer. They are separate from the TinyStories model.</p><h3>Compare two runs</h3><p>Use the arrows to step, Space to play and the progress marks to jump. Switch a setting to rerun the same experiment at the current step. Tool use and Retrieval also accept your own input.</p><p>The robot is a simulation. The agent follows rules, the code tests run built-in functions, and the tool handles only local quotes. Reasoning shows an explicit route search.</p>',
  );
}
function changeLabSetting(key, i) {
  const cfg = systemConfig(),
    atEnd = labState.pos === labState.run.steps.length - 1;
  cfg[key] = i;
  if (key === 'choice') {
    delete cfg.json;
    delete cfg.query;
  }
  if (atEnd) labState.pos = Infinity;
  renderSystems();
}
Object.assign(actions, {
  topic: (id) => {
    labState.id = id;
    labState.pos = 0;
    if (isPages) history.replaceState(null, '', '#lessons/' + id);
    renderSystems();
  },
  'sys-play': systemPlay,
  'sys-first': () => {
    stopSystems();
    showStep(0);
  },
  'sys-move': (i) => {
    stopSystems();
    systemMove(i);
  },
  'sys-step': (i) => {
    stopSystems();
    showStep(i);
  },
  'sys-choice': (i) => changeLabSetting('choice', i),
  'sys-alt': (i) => changeLabSetting('alt', i),
  'sys-help': sysHelp,
  'arm-fit': () => labState.arm?.reset(),
});

function drawLesson(id, d) {
  const mint = '#63efc8',
    blue = '#7fb5ff',
    violet = '#bb9bff',
    yellow = '#ffbe71',
    dim = '#97a9bd';
  const svg = (children) =>
    '<svg class="teaching-svg" role="img" aria-label="' +
    systemTopics[id] +
    ' diagram" viewBox="0 0 740 360">' +
    children +
    '</svg>';
  const text = (x, y, str, fill = dim, size = 14, anchor = 'middle') =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    size +
    '" fill="' +
    fill +
    '" text-anchor="' +
    anchor +
    '" dominant-baseline="middle">' +
    esc(str) +
    '</text>';
  const rect = (x, y, w, h, fill, stroke = 'none', r = 7) =>
    '<rect x="' +
    x +
    '" y="' +
    y +
    '" width="' +
    w +
    '" height="' +
    h +
    '" rx="' +
    r +
    '" fill="' +
    fill +
    '" stroke="' +
    stroke +
    '"/>';
  const line = (x, y, xx, yy, color, width = 1.4, dash = '') =>
    '<line x1="' +
    x +
    '" y1="' +
    y +
    '" x2="' +
    xx +
    '" y2="' +
    yy +
    '" stroke="' +
    color +
    '" stroke-width="' +
    width +
    '" stroke-dasharray="' +
    dash +
    '"/>';
  const disc = (x, y, r, fill, stroke = 'none', w = 1.5) =>
    '<circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="' +
    r +
    '" fill="' +
    fill +
    '" stroke="' +
    stroke +
    '" stroke-width="' +
    w +
    '"/>';
  if (id === 'reasoning') {
    let out = '';
    d.edges.forEach(([a, b, c], i) => {
      const [x, y] = d.points[a],
        [x2, y2] = d.points[b];
      const blocked = i === 4 && d.closed;
      const path = d.route.some(
        (v, k) => (v === a && d.route[k + 1] === b) || (v === b && d.route[k + 1] === a),
      );
      const color = blocked ? '#e8877a' : path ? mint : '#4a6179';
      out += line(x, y, x2, y2, color, path ? 4 : 2, blocked ? '7 7' : '');
      const xx = (x + x2) / 2,
        yy = (y + y2) / 2;
      out +=
        disc(xx, yy, 17, '#101922', color) +
        text(xx, yy, blocked ? '×' : c, blocked ? '#ff9c8b' : path ? mint : '#c8d6e7', 16);
    });
    d.points.forEach(([x, y], j) => {
      const active = d.active === j,
        visited = d.done.includes(j),
        tone = active ? mint : visited ? blue : '#87a0ba';
      if (active) out += disc(x, y, 41, '#4cf8c40e', '#4cf8c450');
      out +=
        disc(x, y, 32, active ? '#15453e' : '#132032', tone, 2) +
        text(x, y, d.names[j], tone, 23) +
        text(x, y + 53, d.dist[j] === Infinity ? '∞' : 'cost ' + d.dist[j], tone, 15);
    });
    return svg(out);
  }
  if (id === 'agents') {
    const nodes = [
      [94, 107, 'Goal'],
      [280, 107, 'Stock'],
      [463, 47, 'Restock'],
      [463, 170, 'Pack'],
      [642, 170, 'Verify'],
      [642, 47, 'Stop'],
    ];
    let out = '';
    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [1, 3],
      [2, 3],
      [3, 4],
      [1, 5],
    ]) {
      const [x, y] = nodes[a],
        [xx, yy] = nodes[b];
      out += line(x, y, xx, yy, d.node === b ? mint : '#384f67', 2, b === 5 ? '4 6' : '');
    }
    nodes.forEach(([x, y, title], i) => {
      const a = i === d.node,
        col = i === 5 ? yellow : mint;
      out +=
        rect(x - 61, y - 23, 122, 46, a ? '#183631' : '#141e29', a ? col : '#344255', 10) +
        text(x, y, title, a ? col : '#c2d0dd', 16);
    });
    out += text(42, 248, 'SHELF', dim, 13, 'start') + text(404, 248, 'PARCEL', dim, 13, 'start');
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 2; j++) {
        const full = i < (j ? d.packed : d.shelf),
          x = (j ? 404 : 42) + i * 72;
        out += rect(
          x,
          270,
          62,
          53,
          full ? (j ? '#195847' : '#392e5e') : '#10151f',
          full ? (j ? mint : violet) : '#354053',
        );
        if (full) out += line(x + 31, 271, x + 31, 291, j ? mint : violet, 7);
      }
    return svg(out);
  }
  if (id === 'coding') {
    return (
      '<div class="code-lab"><div class="eyebrow">price.js</div><pre><em>function</em> price(count) {\n  ' +
      esc(d.code).replace(d.fixed ? '&gt;=' : '&gt;', (a) => '<mark>' + a + '</mark>') +
      '\n}</pre><div class="test-stack">' +
      d.samples
        .map((n, i) => {
          const r = d.results[i];
          return (
            '<div><code>price(' +
            n +
            ')</code><strong>' +
            (r ? r.actual + '¢' : '—') +
            '</strong><span class="' +
            (!r ? '' : r.expected === r.actual ? 'gain' : 'loss') +
            '">' +
            (!r ? 'Ready' : r.expected === r.actual ? '✓ Passed' : '× Expected ' + r.expected + '¢') +
            '</span></div>'
          );
        })
        .join('') +
      '</div></div>'
    );
  }
  if (id === 'tools') {
    return (
      '<div class="tool-lab"><div class="eyebrow">Tool signature</div><code>' +
      esc(d.schema) +
      '</code><div class="tool-route">' +
      ['Request', 'Validate', 'Execute', 'Return']
        .map(
          (n, i) =>
            '<span class="' + (i === d.node ? 'current' : i < d.node ? 'visited' : '') + '">' + n + '</span>',
        )
        .join(icon('arrow', 18)) +
      '</div><div class="tool-json"><div><small>Arguments</small><code>' +
      esc(d.text) +
      '</code></div><div><small>Result</small><code>' +
      esc(d.output) +
      '</code></div></div></div>'
    );
  }
  if (id === 'retrieval') {
    return (
      '<div class="docs-lab"><div class="eyebrow">Query</div><h2>' +
      esc(d.query) +
      '</h2>' +
      (d.phase ? d.ranked : d.docs.map((_, i) => ({ i })))
        .map((r) => {
          const chosen = d.phase >= 2 && d.take.includes(r);
          return (
            '<div class="doc-item ' +
            (chosen ? 'chosen' : '') +
            '"><code>D' +
            (r.i + 1) +
            '</code><span>' +
            esc(d.docs[r.i]).replace(/[A-Za-z0-9]+/g, (m) =>
              r.matches?.includes(m.toLowerCase()) ? '<mark>' + m + '</mark>' : m,
            ) +
            '</span><code>' +
            (d.phase ? r.score.toFixed(2) : '') +
            '</code></div>'
          );
        })
        .join('') +
      '</div>'
    );
  }
  if (id === 'vision') {
    let out = '';
    for (const [a, x, y, col, title] of [
      [d.image, 10, 66, mint, 'Input'],
      [d.filter, 330, 110, violet, 'Filter'],
      [d.output, 572, 110, yellow, 'Output'],
    ]) {
      out += text(x + a.length * 23, 36, title, col, 17);
      a.forEach((row, j) =>
        row.forEach((v, i) => {
          const active = a === d.output && i === d.x && j === d.y;
          out +=
            rect(
              x + 46 * i,
              y + 46 * j,
              42,
              42,
              v ? col + (v < 0 ? '22' : '55') : '#151c27',
              active ? col : '#293341',
              4,
            ) + text(x + 46 * i + 21, y + 46 * j + 21, v ?? '·', v ? col : dim, 18);
        }),
      );
    }
    out +=
      rect(8 + d.x * 46, 64 + d.y * 46, 138, 138, '#5dffcf0c', mint, 5) +
      text(280, 176, '×', dim, 24) +
      text(518, 176, '→', dim, 24);
    return svg(out);
  }
  if (id === 'training') {
    const sx = (x) => 81 + x * 103,
      sy = (y) => 280 - y * 30;
    let out = text(66, 22, 'y', dim, 16) + text(430, 283, 'x', dim, 16);
    for (let j = 0; j < 9; j += 2) out += line(81, sy(j), 405, sy(j), '#2e3a4b') + text(59, sy(j), j);
    out += line(81, 40, 81, 280, dim) + line(81, 280, 405, 280, dim);
    out +=
      '<clipPath id="graphBounds"><rect x="80" y="25" width="328" height="290"/></clipPath><g clip-path="url(#graphBounds)">' +
      line(sx(0), sy(0), sx(3.2), sy(d.weight * 3.2), mint, 3) +
      '</g>';
    d.samples.forEach(([x, y]) => {
      out +=
        line(sx(x), sy(y), sx(x), Math.min(313, Math.max(25, sy(x * d.weight))), yellow, 2, '4 4') +
        disc(sx(x), sy(y), 7, blue) +
        text(sx(x), 302, x);
    });
    out += text(227, 337, 'Prediction   y = ' + d.weight.toFixed(2) + 'x', mint, 15);
    out += text(483, 53, 'Loss per update', dim, 15, 'start');
    const high = Math.max(...d.history);
    d.history.forEach((v, i) => {
      const height = Math.max(2, (184 * v) / high);
      out +=
        rect(
          484 + 26 * i,
          280 - height,
          17,
          height,
          i === d.history.length - 1 ? mint : '#8167c6',
          'none',
          3,
        ) + text(492 + 26 * i, 302, i, dim, 12);
    });
    return svg(out);
  }
  // Accessible schematic for devices without WebGL2.
  const ik = armIK(d.p, d.parts, d.base, d.tool);
  const toScreen = (p) => [338 + p[0] * 104, 298 - p[1] * 105];
  const links = [ik.base, ik.elbow, ik.wrist, d.p].map(toScreen);
  return svg(
    line(10, 300, 730, 300, dim) +
      disc(...toScreen(d.to), 28, '#18483c', mint) +
      links.map((p, i) => (i ? line(...links[i - 1], ...p, blue, 12) : '')).join('') +
      disc(...toScreen(d.cube), 22, yellow),
  );
}

// Bookmark a lesson by name. Location fragments never include prompt data.
function openLessonFragment() {
  const [section, id, detail] = location.hash.slice(1).split('/');
  if (
    isPages &&
    (section === 'lessons' || (section === 'systems' && id === 'vision')) &&
    Object.hasOwn(systemTopics, id)
  ) {
    stop();
    labState.id = id;
    setView('lessons');
    return;
  }
  if (section === 'systems' && Object.hasOwn(systemTopics, id)) {
    stop();
    labState.id = id;
    labState.pos = 0;
    if (isLiveHost || isPages)
      liveLab.lens =
        id === 'vision'
          ? 'route'
          : detail === 'layers'
            ? 'granite'
            : detail === 'compare'
              ? 'compare'
              : 'route';
    setView('systems');
  }
}
loadPrompt(examples[0]);
render();
window.addEventListener('hashchange', openLessonFragment);
if (isLiveHost && !location.hash) setView('systems');
else openLessonFragment();
