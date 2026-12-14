// Spatial event graph. Geometry encodes the observable Ollama protocol.
// No core, curve or particle purports to be a transformer's hidden state.
function makeTraceView(root, pick, onCamera) {
  const T = THREE,
    canvas = root.querySelector('canvas'),
    labels = root.querySelector('.trace-labels');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
  if (!gl) {
    return {
      show(f) {
        labels.innerHTML =
          '<div class="trace-flat">WebGL2 unavailable · Use the run log and token timeline below.</div>';
      },
      dispose() {},
      home() {},
      zoom() {},
    };
  }
  const renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true });
  const world = new T.Scene(),
    cam = new T.PerspectiveCamera(20, 1, 0.1, 120);
  const u = Object.fromEntries(
    Object.entries({
      clockTime: 0,
      focusId: -1,
      hotId: -1,
      pixelRatio: 1,
      stepProgress: -2,
      opening: 1,
      anchor: 0,
      stageScale: 20,
      tracking: 0,
      resolution: new T.Vector2(),
    }).map(([k, v]) => [k, { value: v }]),
  );
  const projector = new T.Vector3(),
    ray = new T.Raycaster(),
    hitPoint = new T.Vector3();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let width,
    height,
    dpr,
    frame,
    last = 0,
    scene,
    signature = '',
    dirty = true,
    view,
    observed,
    labelsDirty = true,
    play = false;
  let angle = 0.32,
    tilt = 0.22,
    zoom = 1,
    disposed = false;
  const mint = '#5deccd',
    blue = '#56c8ff',
    purple = '#b995ff',
    gold = '#ffbf6f',
    coral = '#ff907e';
  const shown = (t) => (t || '∅').replaceAll(' ', '␣').replaceAll('\n', '↵').slice(0, 15);
  function free() {
    if (!scene) return;
    world.remove(scene.group);
    scene.group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    labels.replaceChildren();
  }
  // Each model turn grows a double helix of measured output pieces. Reuse
  // the same GPU buffers for all updates within a turn. A low-probability
  // choice is warmer and further from the center.
  let traces = null;
  function tokenCloud() {
    const max = 1024,
      geo = new T.BufferGeometry();
    const attr = (key, len) => {
      const a = new T.BufferAttribute(new Float32Array(max * len), len);
      geo.setAttribute(key, a);
      return a;
    };
    const pos = attr('position', 3),
      tint = attr('tint', 3),
      size = attr('r', 1);
    const mat = new T.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
        uniform float pixelRatio;attribute vec3 tint;attribute float r;
        varying vec3 colorValue;
        void main(){colorValue=tint;gl_PointSize=pixelRatio*r;
           gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
      `,
      fragmentShader: `
        varying vec3 colorValue;
        void main(){float a=1.-smoothstep(.07,.5,length(gl_PointCoord-.5));
          gl_FragColor=vec4(colorValue,a);}
      `,
    });
    const obj = new T.Points(geo, mat);
    obj.frustumCulled = false;
    obj.renderOrder = 7;
    scene.group.add(obj);
    return (f) => {
      let j = 0;
      for (const c of scene.clusters) {
        const items = f.turns[c.id - 1].tokens;
        const begin = Math.max(0, items.length - 124);
        for (let k = begin; k < items.length && j < max; k++, j++) {
          const token = items[k],
            v = Math.min(1, Math.max(0, Math.exp(token.lp)));
          const a = k * 0.339,
            scale = c.radius * (1.03 + 0.29 * (1 - v));
          pos.setXYZ(
            j,
            c.pos[0] + scale * Math.sin(a),
            c.pos[1] + scale * Math.cos(a),
            c.pos[2] + c.radius * ((k % 41) / 41 - 0.5) * 1.7,
          );
          tint.setXYZ(j, 1 - 0.72 * v, 0.53 + 0.46 * v, 0.25 + 0.65 * v);
          size.setX(j, k === items.length - 1 ? 11 : 3.7 + 3.4 * (1 - v));
        }
      }
      geo.setDrawRange(0, j);
      pos.needsUpdate = tint.needsUpdate = size.needsUpdate = true;
    };
  }
  function resultLabel(call) {
    if (!call.result) return call.phase === 'proposal' ? 'Proposed' : 'Checking';
    const r = call.result;
    if (r.error) return 'Rejected';
    if ('total_cents' in r) return '$' + (r.total_cents / 100).toFixed(2);
    if ('value' in r) return String(r.value);
    if ('passed' in r) return r.passed + ' / ' + r.total + ' passed';
    if ('available' in r) return r.available + ' in stock';
    if ('packed' in r) return r.packed + ' packed';
    if ('in_parcel' in r) return r.in_parcel + ' in parcel';
    if ('reachable' in r) return r.reachable ? 'Reachable' : 'Out of range';
    if ('weight' in r) return 'w = ' + r.weight.toFixed(3);
    if ('matches' in r) return r.matches.length + ' matches';
    return 'Returned';
  }
  function build(f, mode) {
    free();
    const g = makeNetworkMesh(T, u);
    const { box, glow, line, frame: edge, spark, ring, wire, blend, rand } = g;
    const plus = (p, a, b, c) => [p[0] + a, p[1] + b, p[2] + c];
    const nodes = [];
    function tag(p, title, detail, tint, idx, side, offset, id) {
      const el = document.createElement(idx == null ? 'div' : 'button');
      el.className = 'trace-tag ' + side;
      el.style.setProperty('--accent', tint);
      el.innerHTML = '<strong>' + esc(title) + '</strong><small>' + esc(detail) + '</small>';
      if (idx != null) {
        el.onclick = () => pick(idx);
        el.title = 'Inspect this event';
      }
      labels.append(el);
      nodes.push({ p, el, side, offset, id, title });
    }
    function target(p, r, id, index) {
      if (index != null)
        g.target(
          p,
          [r * 2, r * 2, r * 2],
          id,
          () => [],
          () => pick(index),
        );
    }
    function source(p, col, id, idx, title, desc, r) {
      glow(p, col, r * 2.8, r * 2.5, 0.38, id);
      glow(p, col, r * 2.9, r * 0.14, 0.83, id);
      spark(p, col, 5 + r * 28, 1.62, id);
      for (let i = 0; i < 5; i++)
        ring(
          plus(p, (i - 2) * r * 0.19, 0, 0),
          r * (0.8 - 0.04 * Math.abs(i - 2)),
          col,
          0.57,
          id,
          0.26 + i * 0.13,
          0.95,
          i * 0.7,
        );
      for (let i = 0; i < 80; i++) {
        const a = rand() * 6.28,
          b = rand() * r * 0.91;
        spark(plus(p, (rand() - 0.5) * r, Math.sin(a) * b, Math.cos(a) * b), col, 1.5 + rand() * 2, 0.85, id);
      }
      target(p, r, id, idx);
      tag(plus(p, 0, -r, 0), title, desc, col, idx, 'bottom', 12, id);
    }
    function modelCore(p, r, col, id, idx, title, detail) {
      glow(p, col, r * 1.75, r * 1.9, 0.38, id);
      const inner = blend(col, '#eefbff', 0.45);
      for (let z = 0; z < 5; z++) {
        const x = (z - 2) * r * 0.265;
        const a = plus(p, x, 0, 0);
        const size = r * (1.72 - 0.125 * Math.abs(z - 2));
        box(a, [0.05 * r, size, size * 0.81], col, 0.5, id, 1);
        edge(a, [0.064 * r, size, size * 0.81], inner, id, 0.69);
        for (let i = 0; i < 11; i++)
          for (let j = 0; j < 9; j++) {
            const v = rand();
            spark(
              plus(a, 0.034 * r, (i - 5) * size * 0.085, (j - 4) * size * 0.084),
              col,
              (1 + v * 3.6) * Math.min(1, r),
              0.42 + v,
              id,
            );
            if (v > 0.75)
              box(
                plus(a, 0, (i - 5) * size * 0.085, (j - 4) * size * 0.084),
                [r * 0.057, size * 0.066, size * 0.064],
                col,
                v * 0.7,
                id,
              );
          }
        for (const sign of [-1, 1])
          spark(plus(a, 0.04 * r, sign * size * 0.5, size * 0.407), inner, 4, 0.84, id);
      }
      for (let i = 0; i < 4; i++)
        ring(p, r * (1.01 + i * 0.078), col, 0.51 - i * 0.074, id, 1.1 + 0.23 * i, 0.74 + i * 0.053, i);
      glow(p, col, r * 0.56, r * 0.87, 0.47, id);
      target(p, r * 0.83, id, idx);
      tag(plus(p, 0, r * 1.18, 0), title, detail, col, idx, 'top', -8, id);
    }
    function toolNode(p, call, id, r) {
      const col = call.phase === 'rejected' ? coral : gold;
      for (let j = 0; j < 3; j++) {
        const center = plus(p, 0, (j - 1) * r * 0.42, 0);
        box(center, [r * 1.52, r * 0.31, r * 1.3], col, 0.38, id, 1);
        edge(center, [r * 1.52, r * 0.31, r * 1.3], col, id, 0.89);
        for (let k = -2; k < 3; k++) spark(plus(center, 0.25 * r * k, 0, r * 0.69), col, 5, 0.83, id);
      }
      glow(p, col, r * 1.96, r * 1.65, 0.28, id);
      target(p, r, id, call.index);
      tag(plus(p, 0, -r * 0.72, 0), call.name, resultLabel(call), col, call.index, 'bottom', 8, id);
    }
    function bundle(a, b, col, end, id, n, spread = 0.32, bend = 0) {
      const dx = b[0] - a[0];
      for (let j = 0; j < n; j++) {
        const t = j / n,
          ang = t * 6.283,
          dy = spread * Math.sin(ang),
          dz = spread * Math.cos(ang);
        wire(
          plus(a, 0, dy * 0.5, dz * 0.5),
          plus(a, dx * 0.43, dy + bend, dz * 1.34),
          plus(b, -dx * 0.43, dy * 0.72 + bend, -dz),
          plus(b, 0, dy * 0.5, dz * 0.5),
          col,
          end,
          0.53 + rand() * 0.76,
          0.23 + rand() * 0.48,
          id,
          0.82 + rand(),
        );
      }
    }
    if (mode === 'tokens' && f.lastToken) {
      const tok = f.lastToken;
      const a = [-4.46, 0, 0],
        b = [-1.64, 0, 0];
      source(
        a,
        mint,
        0,
        f.turns[tok.turn - 1].tokens.at(-2)?.index,
        'Previous',
        shown(f.turns[tok.turn - 1].tokens.at(-2)?.piece || 'Context'),
        0.44,
      );
      modelCore(b, 0.9, blue, 1, tok.index, 'Decode', 'Turn ' + tok.turn);
      bundle(a, b, mint, blue, 1, 46, 0.61);
      tok.top.forEach(([part, lp], i) => {
        const p = [2.6 + (i % 2) * 0.64, (1.5 - i) * 1.055, Math.sin(i * 2) * 0.7];
        const chosen = part === tok.piece;
        const prob = Math.exp(lp),
          tone = chosen ? mint : purple,
          rad = 0.12 + 0.24 * Math.sqrt(prob);
        bundle(
          b,
          p,
          blue,
          tone,
          2 + i,
          Math.round(6 + 30 * Math.sqrt(prob)),
          0.08 + 0.24 * Math.sqrt(prob),
          0,
        );
        glow(p, tone, rad * 2, rad * 2, 0.46, i + 2);
        spark(p, tone, 13, 1, i + 2);
        ring(p, rad, tone, 0.86, 2 + i, 1.48);
        tag(
          plus(p, rad + 0.11, 0, 0),
          shown(part),
          pct(prob) + (chosen ? ' ✓' : ''),
          tone,
          tok.index,
          'right',
          0,
          i + 2,
        );
      });
    } else {
      const turns = f.turns,
        n = Math.max(1, turns.length, f.slots || 0);
      const nodesInPath = [];
      const row = n === 1 ? 0 : 0.69;
      const radius = n === 1 ? 1.21 : Math.min(0.76, 2.48 / n);
      const from = [-5.05, 0, 0.12],
        to = [5.04, 0, -0.14];
      source(from, mint, 0, f.started ? 0 : null, 'Prompt', f.started ? 'Sent' : 'Input', 0.44);
      let prev = from,
        lastColor = mint;
      for (let k = 0; k < Math.max(1, turns.length); k++) {
        const t = turns[k];
        const id = k + 1,
          tone = blend(blue, purple, k / Math.max(1, n - 1));
        const x = n === 1 ? 0 : -3.35 + (6.7 * k) / (n - 1);
        const y = row + (k % 2 ? 0.04 : 0);
        const pos = [x, y, 0.33 * Math.cos(k * 1.7)];
        const title = t
          ? t.calls.length && t.purpose === 'Decision'
            ? 'Turn ' + t.num
            : t.text && t.purpose === 'Decision'
              ? 'Answer'
              : t.purpose
          : 'Model';
        const detail = t ? t.tokens.length + ' pieces' : f.model;
        modelCore(pos, radius, tone, id, t?.index, title, detail);
        if (k && turns[k - 1].review) {
          // The verifier receives its own copy of the original task, never the draft.
          bundle(from, pos, mint, tone, id, 26, 0.24, -1.21);
        } else bundle(prev, pos, lastColor, tone, id, n === 1 ? 76 : 27, n === 1 ? 0.84 : 0.28);
        prev = pos;
        lastColor = tone;
        if (t) nodesInPath.push({ pos, id, radius });
        t?.calls.forEach((call, j) => {
          const mid = n === 1 ? 2.43 : x + 3.35 / (n - 1);
          const dest = [
            Math.min(4.6, mid) + (j - (t.calls.length - 1) / 2) * 0.88,
            -0.99,
            Math.sin(k) * 0.47,
          ];
          bundle(pos, dest, tone, gold, id, 24, 0.22);
          toolNode(dest, call, k + 12, 0.45);
          prev = dest;
          lastColor = call.phase === 'rejected' ? coral : gold;
        });
      }
      const finalColor = f.done && f.done !== 'Run ended' ? coral : f.done ? mint : '#8496bc';
      if (f.done || !f.started || turns.at(-1)?.text)
        bundle(prev, to, lastColor, finalColor, 10, n === 1 ? 75 : 24, n === 1 ? 0.72 : 0.21);
      if (f.done || !f.started || turns.at(-1)?.text)
        source(
          to,
          f.inventory && (!f.inventory.parcel || !f.inventory.inspected) ? coral : finalColor,
          10,
          f.done ? f.index : null,
          f.done ? 'Finish' : 'Output',
          f.inventory ? f.inventory.parcel + ' in parcel' : f.done || '',
          0.36,
        );
      f.clusters = nodesInPath;
    }
    scene = g.finish();
    scene.tags = nodes;
    scene.clusters = f.clusters || [];
    traces = scene.clusters.length ? tokenCloud() : null;
    world.add(scene.group);
    labelsDirty = dirty = true;
  }
  function project() {
    const scale = Math.min(width / 12.25, height / 5.12) * zoom;
    const r = (0.5 * height) / Math.tan((cam.fov * Math.PI) / 360) / scale;
    cam.position.set(
      r * Math.sin(angle) * Math.cos(tilt),
      r * Math.sin(tilt),
      r * Math.cos(angle) * Math.cos(tilt),
    );
    cam.aspect = width / height;
    cam.lookAt(0, 0, 0);
    cam.setViewOffset(width, height, scale * 0.27 * Math.sin(2 * angle), 0, width, height);
    cam.updateMatrixWorld();
    u.stageScale.value = r * Math.min(1.6, scale / 76);
    const used = [];
    for (const n of scene.tags) {
      const el = n.el;
      projector.set(...n.p).project(cam);
      const x = ((1 + projector.x) * width) / 2,
        y = ((1 - projector.y) * height) / 2 + n.offset;
      const dense = width < 550 && scene.clusters.length >= 4;
      const short = n.title === 'inspect_parcel' ? 'inspect' : n.title.replace('Turn ', 'T');
      el.querySelector('strong').textContent = dense ? short : n.title;
      el.classList.toggle('dense', dense);
      const collide = used.some(
        (p) => Math.abs(p[0] - x) < (dense ? 32 : width < 550 ? 49 : 78) && Math.abs(p[1] - y) < 34,
      );
      el.hidden = collide || x < -4 || x > width + 4 || y < 0 || y > height;
      if (el.hidden) continue;
      used.push([x, y]);
      el.style.left = Math.max(34, Math.min(width - 35, x)) + 'px';
      el.style.top =
        Math.max(n.side === 'top' ? 37 : 16, Math.min(height - (n.side === 'bottom' ? 36 : 14), y)) + 'px';
    }
    labelsDirty = false;
  }
  function schedule() {
    if (!disposed && !frame && width && height && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function draw(time) {
    frame = 0;
    if (!scene || !width || !height || disposed || document.hidden) return;
    if (!dirty && time - last < (play ? 15 : 42)) {
      schedule();
      return;
    }
    last = time;
    if (labelsDirty) project();
    u.clockTime.value = reduce.matches ? 0 : time * 0.001;
    u.stepProgress.value = play ? (time % 750) / 750 : -2;
    renderer.render(world, cam);
    dirty = false;
    if (!reduce.matches && play) schedule();
  }
  function update() {
    labelsDirty = dirty = true;
    schedule();
  }
  const obs = new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    dpr = Math.min(2, Math.max(1.5, devicePixelRatio), Math.sqrt(3000000 / (width * height)));
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    u.pixelRatio.value = dpr;
    u.resolution.value.set(width * dpr, height * dpr);
    update();
  });
  obs.observe(canvas);
  function hit(e) {
    if (!scene) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      { x: (2 * (e.clientX - r.left)) / width - 1, y: 1 - (2 * (e.clientY - r.top)) / height },
      cam,
    );
    let node,
      dist = Infinity;
    for (const t of scene.targets) {
      if (!ray.ray.intersectBox(t.bounds, hitPoint)) continue;
      const v = hitPoint.distanceToSquared(cam.position);
      if (v < dist) {
        dist = v;
        node = t;
      }
    }
    return node;
  }
  let drag = null;
  canvas.onpointerdown = (e) => {
    drag = { x: e.clientX, y: e.clientY, angle, tilt };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!drag) {
      const t = hit(e);
      canvas.style.cursor = t ? 'pointer' : 'grab';
      u.hotId.value = t?.id ?? -1;
      dirty = true;
      schedule();
      return;
    }
    angle = drag.angle - (e.clientX - drag.x) * 0.007;
    tilt = Math.max(-1.28, Math.min(1.28, drag.tilt + (e.clientY - drag.y) * 0.007));
    onCamera?.({ angle, tilt, zoom });
    update();
  };
  canvas.onpointerup = (e) => {
    if (drag && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) hit(e)?.click();
    drag = null;
  };
  canvas.onpointercancel = () => (drag = null);
  const adjust = (k) => {
    zoom = Math.min(3.2, Math.max(0.48, zoom * k));
    update();
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    const z = Math.exp(-e.deltaY * 0.0016);
    const t = hit(e);
    if (
      liveLab.lens === 'route' &&
      labState.id !== 'vision' &&
      t?.id > 0 &&
      t.id < 10 &&
      z > 1 &&
      zoom * z > 1.24
    ) {
      t.click();
      return;
    }
    adjust(z);
    onCamera?.({ angle, tilt, zoom });
  };
  document.addEventListener('visibilitychange', schedule);
  return {
    show(f, mode, running) {
      play = running;
      const t = f.turns.at(-1);
      const stamp = [
        mode,
        !!f.started,
        f.turns.length,
        f.slots,
        f.done,
        ...f.turns.map((t) => t.calls.map((c) => c.phase).join() + !!t.text),
        mode === 'tokens' ? f.lastToken?.index : '',
      ].join('|');
      if (stamp !== signature || observed !== f.run) {
        signature = stamp;
        observed = f.run;
        build(f, mode);
      }
      traces?.(f);
      if (mode !== 'tokens')
        for (const tag of scene.tags) {
          const turn = f.turns[tag.id - 1];
          if (turn && tag.id <= 9) {
            tag.el.querySelector('small').textContent =
              turn.tokens.length + (turn.context ? ' pieces ↗' : ' pieces');
            if (turn.context)
              tag.el.title = 'Open ' + turn.context.layers + ' Granite layers for call ' + turn.num;
          }
        }
      u.focusId.value = mode === 'tokens' ? 2 : t?.calls.length ? t.num + 11 : (t?.num ?? 0);
      dirty = true;
      schedule();
    },
    zoom: adjust,
    pose: () => ({ angle, tilt, zoom }),
    sync: (pose) => {
      ({ angle, tilt, zoom } = pose);
      update();
    },
    home() {
      angle = 0.32;
      tilt = 0.22;
      zoom = 1;
      update();
    },
    dispose() {
      disposed = true;
      obs.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', schedule);
      free();
      renderer.dispose();
    },
  };
}
