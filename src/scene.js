// The WebGL scene stays resident during orbit, playback and cursor inspection.
// Only a different model position or layout needs new buffers.
function createScene(canvas, labels, hint, events) {
  const T = THREE;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
    premultipliedAlpha: true,
  });
  if (!gl) {
    document.body.classList.add('fallback');
    return createCanvasFallback(canvas, labels, hint, events);
  }
  canvas.dataset.renderer = 'Three.js r' + T.REVISION;
  const renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(16, 1, 0.05, 180);
  const ray = new T.Raycaster(),
    intersection = new T.Vector3(),
    projected = new T.Vector3();
  const u = Object.fromEntries(
    Object.entries({
      clockTime: 0,
      focusId: 0,
      hotId: -1,
      pixelRatio: 1,
      stepProgress: -2,
      opening: 1,
      anchor: 0,
      tracking: 0,
      stageScale: 20,
      resolution: new T.Vector2(),
    }).map(([k, value]) => [k, { value }]),
  );
  const soft = gl.getExtension('WEBGL_debug_renderer_info');
  const software = soft && /swiftshader|llvmpipe/i.test(gl.getParameter(soft.UNMASKED_RENDERER_WEBGL));
  let width = 0,
    height = 0,
    dpr = 1,
    frame = 0,
    dirty = true,
    lastFrame = 0,
    drawn = 0;
  let yaw = 0.408,
    pitch = 0.216,
    zoom = 1,
    panX = 0,
    panY = 0,
    showLabels = true,
    data,
    snapshot,
    layout,
    mode,
    auto = false;
  let openedAt = -1000,
    tween = null,
    startedAt = 0,
    dragging = false;
  let follow = false,
    tracking = 0,
    center = 0;
  const foc = () => (data?.lens === 'heads' ? data.head : data.index);
  function release() {
    if (!layout) return;
    scene.remove(layout.group);
    layout.group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    layout.dispose?.();
    labels.replaceChildren();
  }
  function build(next) {
    release();
    const batch = makeNetworkMesh(T, u);
    if (next.lens === 'weights') weightLayout(next, batch);
    else networkLayout(next, batch);
    layout = batch.finish();
    if (next.lens === 'weights') addWeightFaces(T, layout, u);
    scene.add(layout.group);
    for (const t of layout.tags) {
      const el = document.createElement(t.action ? 'button' : 'span');
      el.className = 'spatial ' + t.cls;
      el.style.setProperty(
        '--ink',
        Array.isArray(t.color) ? 'rgb(' + t.color.map((k) => Math.round(k * 255)) + ')' : t.color,
      );
      if (t.action) {
        el.dataset.do = t.action;
        if (t.value != null) el.dataset.value = t.value;
      }
      el.textContent = t.text;
      if (t.cls === 'probe') el.title = 'Final readout applied at this layer · Click to trace';
      if (t.cls.startsWith('sheet-name')) el.title = next.tips[t.id] || t.text;
      labels.append(el);
      t.el = el;
    }
  }
  function projectTags() {
    if (!showLabels) return;
    const compact = width < 720,
      used = [];
    const tags = layout.tags;
    for (const t of tags) {
      const el = t.el;
      const main = t.cls.startsWith('sheet-name') && t.id < 7;
      const probe = t.cls === 'probe';
      if (
        (probe && (compact || height < 310)) ||
        (t.cls === 'head-number' && width < 570) ||
        (t.cls === 'skip' && compact)
      ) {
        el.hidden = true;
        continue;
      }
      projected.set(...t.p).project(camera);
      let x = (projected.x + 1) * width * 0.5,
        y = (1 - projected.y) * height * 0.5 + t.offset;
      if (tracking > 0.5 && t.id !== foc() && t.cls !== 'head-number' && t.cls !== 'skip') {
        el.hidden = true;
        continue;
      }
      if (t.cls === 'pole' && (x < 0 || x > width)) {
        el.hidden = true;
        continue;
      }
      if (t.cls === 'pole') x = Math.min(width - 35, Math.max(35, x));
      const collision =
        (main || probe) &&
        used.some(([a, b]) => Math.abs(a - x) < (compact ? 29 : 61) && Math.abs(b - y) < 19);
      el.hidden = collision || x < 8 || x > width - 8 || y < 7 || y > height - 8 || projected.z >= 1;
      if (el.hidden) continue;
      if (main || probe) used.push([x, y]);
      if (main) {
        const name = compact ? data.short[t.id] : t.text;
        if (el.textContent !== name) el.textContent = name;
      }
      el.classList.toggle('current', t.id === foc());
      el.style.left = x.toFixed(1) + 'px';
      el.style.top = y.toFixed(1) + 'px';
    }
  }
  function cameraPose() {
    u.tracking.value = tracking;
    const special = data.open || data.lens !== 'flow';
    const fx = data.lens === 'heads' ? 11.9 : 12.04;
    const fy = data.lens === 'heads' ? 4.89 : data.open ? 5.6 : data.lens === 'weights' ? 5.45 : 4.92;
    const usable = Math.max(120, height - (special ? 60 : 48));
    const scale = Math.min(width / fx, usable / fy) * zoom * (1 + tracking * (data.open ? 0.3 : 0.36));
    const radius = (height * 0.5) / Math.tan((camera.fov * Math.PI) / 360) / scale;
    const q = Math.cos(pitch);
    camera.position.set(Math.sin(yaw) * q * radius, Math.sin(pitch) * radius, Math.cos(yaw) * q * radius);
    camera.position.x += center;
    camera.lookAt(center, 0, 0);
    camera.aspect = width / height;
    const shift = -scale * 0.4 * Math.sin(2 * yaw) * Math.min(1, zoom) * (1 - tracking);
    camera.setViewOffset(width, height, -panX - shift, -panY - (special ? 10 : 0), width, height);
    camera.updateMatrixWorld();
    u.stageScale.value = radius * Math.min(zoom, 2) * Math.min(1.2, scale / 85);
    projectTags();
  }
  function schedule() {
    if (!frame && width > 0 && height > 0 && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function refresh() {
    dirty = true;
    schedule();
  }
  function draw(t) {
    frame = 0;
    if (!data || !width || !height || document.hidden || gl.isContextLost()) return;
    const dt = Math.min(50, t - lastFrame);
    const active = follow && data.lens === 'flow';
    const goal = active
      ? (data.open ? [-4.89, -3.29, -1.56, 0, 1.54, 3.24, 4.86] : [-4.08, -2.66, -1.33, 0, 1.33, 2.66, 4.08])[
          data.index
        ]
      : 0;
    const ease = reduce.matches ? 1 : 1 - Math.exp(-dt / 125);
    const amount = active ? 1 : 0;
    const moving = Math.abs(goal - center) + Math.abs(tracking - amount) > 0.001;
    if (moving) {
      center += (goal - center) * ease;
      tracking += (amount - tracking) * ease;
      dirty = true;
    }
    if (!dirty && !tween && !data.playing && !auto && t - drawn < (software ? 62 : 30)) {
      schedule();
      return;
    }
    drawn = t;
    lastFrame = t;
    if (auto && !dragging) {
      yaw += dt * 0.00022;
      dirty = true;
    }
    if (tween) {
      const a = Math.min(1, Math.max(0, (t - tween.start) / 450)),
        k = a * a * (3 - 2 * a);
      yaw = tween.from[0] * (1 - k) + tween.to[0] * k;
      pitch = tween.from[1] * (1 - k) + tween.to[1] * k;
      if (a === 1) tween = null;
      dirty = true;
    }
    const fade = reduce.matches ? 1 : Math.max(0, Math.min(1, (t - openedAt) / 480));
    u.opening.value = 1 - (1 - fade) ** 3;
    labels.style.opacity = String(Math.min(1, fade * 2));
    if (dirty) cameraPose();
    dirty = false;
    u.clockTime.value = reduce.matches ? 0 : t * 0.001;
    u.stepProgress.value = data.playing ? (t - startedAt) / data.duration : -2;
    renderer.render(scene, camera);
    if ((!reduce.matches && data.lens !== 'weights') || auto || tween || moving) schedule();
  }
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    dpr = Math.min(
      software ? 1.05 : 2,
      Math.max(1.68, devicePixelRatio),
      Math.sqrt(3600000 / (width * height)),
    );
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    u.pixelRatio.value = dpr;
    u.resolution.value.set(width * dpr, height * dpr);
    refresh();
  }
  function changeZoom(z) {
    zoom = Math.max(0.42, Math.min(5, z));
    events.zoom(zoom);
    refresh();
  }
  function home(smooth = false, angle) {
    const [a, b] =
      angle ||
      (data?.lens === 'heads' ? [0.28, 0.12] : data?.lens === 'weights' ? [0.57, 0.19] : [0.408, 0.216]);
    if (smooth && !reduce.matches)
      tween = {
        from: [yaw, pitch],
        to: [a + Math.round((yaw - a) / (2 * Math.PI)) * 2 * Math.PI, b],
        start: performance.now(),
      };
    else {
      yaw = a;
      pitch = b;
      tween = null;
    }
    panX = panY = 0;
    changeZoom(1);
  }
  function hit(e) {
    if (!layout || !width || !height) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      { x: (2 * (e.clientX - r.left)) / width - 1, y: 1 - (2 * (e.clientY - r.top)) / height },
      camera,
    );
    let target = null,
      nearest = Infinity;
    for (const node of layout.targets) {
      if (tracking > 0.8 && node.id !== foc() && !data.open) continue;
      const q = ray.ray.intersectBox(node.bounds, intersection);
      if (!q) continue;
      const distance = q.distanceToSquared(camera.position);
      if (distance < nearest) {
        nearest = distance;
        target = node;
        target.hit = q.clone();
      }
    }
    return target;
  }
  function clear() {
    hint.hidden = true;
    canvas.style.cursor = '';
    if (u.hotId.value !== -1) {
      u.hotId.value = -1;
      refresh();
    }
  }
  function hover(e) {
    const target = hit(e);
    if (!target) {
      clear();
      return;
    }
    const [name, value, desc] = target.describe(target.hit);
    if (target.id !== u.hotId.value) {
      u.hotId.value = target.id;
      refresh();
    }
    canvas.style.cursor = 'pointer';
    hint.innerHTML =
      '<b>' + esc(name) + '</b> <code>' + esc(value) + '</code><small>' + esc(desc) + '</small>';
    hint.hidden = false;
    hint.style.left = Math.max(7, Math.min(width - hint.offsetWidth - 7, e.offsetX + 17)) + 'px';
    hint.style.top = Math.max(5, e.offsetY - hint.offsetHeight - 18) + 'px';
  }
  const pointers = new Map();
  let pan = false,
    gap = 0;
  function distance() {
    const [a, b] = pointers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  canvas.onpointerdown = (e) => {
    clear();
    tween = null;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging = pointers.size > 1;
    pan = e.shiftKey || e.button !== 0;
    if (dragging) gap = distance();
    canvas.style.cursor = 'grabbing';
  };
  canvas.onpointermove = (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') hover(e);
      return;
    }
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (!dragging && Math.hypot(dx, dy) < 3) return;
    dragging = true;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size > 1) {
      const dist = distance();
      if (gap > 0) changeZoom((zoom * dist) / gap);
      gap = dist;
    } else if (pan) {
      panX += dx;
      panY += dy;
    } else {
      yaw -= dx * 0.006;
      pitch = Math.max(-1.48, Math.min(1.48, pitch + dy * 0.006));
    }
    refresh();
  };
  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId);
    if (!dragging && e.button === 0) {
      const target = hit(e);
      if (target) target.click(target.hit);
    }
    if (!pointers.size) dragging = false;
    clear();
  };
  canvas.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
    dragging = false;
    clear();
  };
  canvas.onpointerleave = clear;
  canvas.oncontextmenu = (e) => e.preventDefault();
  let wheelLock = 0;
  canvas.onwheel = (e) => {
    e.preventDefault();
    clear();
    const now = performance.now();
    if (now < wheelLock) return;
    const z = zoom,
      next = zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.009 : 0.0017));
    // Crossing a threshold over a decoder opens its operation view. Background
    // zoom remains continuous. A short lock absorbs trackpad momentum.
    if (data.lens === 'flow' && !data.open && z < 1.5 && next >= 1.5) {
      const picked = hit(e);
      if (picked?.id >= 1 && picked.id <= 5) {
        wheelLock = now + 440;
        data.pick(picked.id);
        return;
      }
    }
    if (data.open && z > 0.74 && next <= 0.74) {
      wheelLock = now + 440;
      events.fold();
      return;
    }
    changeZoom(next);
    const k = zoom / z - 1;
    panX -= (e.offsetX - width / 2 - panX) * k;
    panY -= (e.offsetY - height / 2 - panY) * k;
    if (Math.abs(zoom - 1) < 0.012) {
      panX = panY = 0;
    }
  };
  new ResizeObserver(resize).observe(canvas);
  document.addEventListener('visibilitychange', refresh);
  reduce.addEventListener('change', refresh);
  canvas.addEventListener('webglcontextrestored', resize);
  resize();
  return {
    set(next) {
      const key = [
        next.lens,
        next.open,
        next.open || next.lens !== 'flow' ? next.layer : -1,
        next.lens === 'heads' ? next.head : -1,
        next.temperature,
      ].join('/');
      const changed = mode !== key;
      const fly = data && next.open && !data.open && next.lens === 'flow';
      const recenter = data && (next.lens !== data.lens || next.open !== data.open);
      data = next;
      if (changed || snapshot !== next.token) {
        if (fly) {
          u.anchor.value = (next.layer - 2) * 1.33;
          openedAt = performance.now();
        } else if (changed) openedAt = -1000;
        build(next);
        snapshot = next.token;
        mode = key;
      }
      if (recenter) home(true);
      startedAt = performance.now();
      u.focusId.value = foc();
      clear();
      refresh();
    },
    play(on, duration) {
      data.playing = on;
      data.duration = duration;
      startedAt = performance.now();
      refresh();
    },
    zoom(dir) {
      changeZoom(zoom * (dir > 0 ? 1.16 : 1 / 1.16));
    },
    reset() {
      home(true);
    },
    angle(a, b) {
      home(true, [a, b]);
    },
    follow(value) {
      follow = value;
      if (value) home(true, [0.595, 0.12]);
      else home(true);
      refresh();
    },
    orbit() {
      auto = !auto;
      refresh();
      return auto;
    },
    labels() {
      showLabels = !showLabels;
      labels.hidden = !showLabels;
      refresh();
      return showLabels;
    },
    stats() {
      return { ...renderer.info.render, geometries: renderer.info.memory.geometries };
    },
  };
}
