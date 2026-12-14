// Perspective projection and picking in model space. Render the glass, grids
// and fibers once per camera change, then animate only light moving along them.
function createCanvasFallback(canvas, labels, hint, events) {
  const ctx = canvas.getContext('2d');
  const fx = document.createElement('canvas');
  fx.className = 'particles';
  canvas.after(fx);
  const light = fx.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let W, H, dpr, data, scale, co, si, up, tilt, origin;
  let yaw = 0.52,
    pitch = 0.24,
    zoom = 1,
    pan = [0, 0],
    showLabels = true;
  let fibers = [],
    shapes = [],
    hovered = -1,
    frame = 0,
    dirty = true,
    last = -1;
  let seed;
  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function rgb(hex) {
    return hex.match(/[a-f0-9]{2}/gi).map((s) => parseInt(s, 16));
  }
  const rgba = (c, a) => 'rgba(' + c.join(',') + ',' + Math.max(0, Math.min(1, a)) + ')';
  const blend = (a, b, r) => a.map((v, i) => Math.round(v * (1 - r) + b[i] * r));
  const white = [252, 255, 255];
  const point = (x, y, z) => {
    const d = z * co - x * si;
    const factor = (scale * 31) / (31 + d * up + y * tilt);
    return [origin[0] + (x * co + z * si) * factor, origin[1] + (y * up - d * tilt) * factor];
  };
  function line(points, stroke, thickness = 1, fill) {
    ctx.beginPath();
    for (const p of points) ctx.lineTo(...p);
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = thickness;
      ctx.stroke();
    }
  }
  function glow(c, p, r, color, intensity, ratio = 1) {
    c.save();
    c.translate(...p);
    c.scale(1, ratio);
    const gradient = c.createRadialGradient(0, 0, 0, 0, 0, r);
    gradient.addColorStop(0, rgba(color, intensity));
    gradient.addColorStop(0.3, rgba(color, intensity * 0.52));
    gradient.addColorStop(1, rgba(color, 0));
    c.fillStyle = gradient;
    c.fillRect(-r, -r, r * 2, r * 2);
    c.restore();
  }
  function dot(c, p, r, color) {
    c.beginPath();
    c.arc(...p, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
  }
  function rect(x, y, z, h, w) {
    return [point(x, y, z), point(x, y + h, z), point(x, y + h, z + w), point(x, y, z + w)];
  }
  function sheet(i, x, color, vector) {
    const focused = data.index === i,
      hot = hovered === i;
    const w = 0.645,
      h = 1.15,
      edge = 0.049;
    const back = rect(x - edge, -h, -w, h * 2, w * 2);
    const face = rect(x + edge, -h, -w, h * 2, w * 2);
    const border = blend(color, white, 0.44);
    const center = point(x, 0, 0);
    const arr = [...vector].map(Math.abs).sort((a, b) => a - b);
    const max = arr[Math.floor(arr.length * 0.94)] || 1;
    glow(ctx, center, 0.92 * scale, color, focused ? 0.19 : 0.1, 1.93);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.shadowColor = rgba(color, 0.94);
    ctx.shadowBlur = (focused ? 15 : 7) * dpr;
    line(back, rgba(color, 0.76), 1.1, rgba(color, 0.1));
    line([back[0], back[3], face[3], face[0]], rgba(border, 0.63), 0.8, rgba(color, 0.23));
    line([back[0], back[1], face[1], face[0]], rgba(border, 0.8), 1, rgba(color, 0.26));
    ctx.shadowBlur = 0;
    const g = ctx.createLinearGradient(...face[0], ...face[2]);
    g.addColorStop(0, rgba(color, 0.44));
    g.addColorStop(0.3, rgba(color, 0.16));
    g.addColorStop(0.58, rgba(color, 0.21));
    g.addColorStop(1, rgba(color, 0.44));
    line(face, rgba(border, 0.75), 0.85, g);
    // One large tile per coordinate. Small etchings inside a tile are decorative.
    const count = vector.length === 512 ? 16 : 8;
    const rows = Math.ceil(vector.length / count);
    const dy = (h * 2 - 0.08) / rows,
      dz = (w * 2 - 0.08) / count;
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < vector.length; k++) {
      const y = -h + 0.04 + dy * Math.floor(k / count),
        z = -w + 0.04 + dz * (k % count);
      const power = Math.min(1, Math.abs(vector[k]) / max);
      const tint = blend(color, white, 0.045 + power * 0.19);
      const cell = rect(x + edge, y + 0.04 * dy, z + 0.065 * dz, dy * 0.92, dz * 0.87);
      line(cell, rgba(tint, 0.17 + 0.2 * power), 0.35, rgba(tint, 0.025 + 0.39 * power ** 1.4));
      if (scale > 32 && rows < 20) {
        for (let s = 0; s < 9; s++) {
          const a = ((s % 3) + 0.5) / 3,
            b = (Math.floor(s / 3) + 0.5) / 3;
          const p = point(x + edge, y + b * dy, z + a * dz);
          const r = (random() * 0.55 + 0.25) * Math.min(1.6, scale / 90);
          ctx.fillStyle = rgba(tint, (0.085 + power * 0.9) * random());
          ctx.fillRect(p[0] - r / 2, p[1] - r / 2, r, r * 1.6);
        }
      }
    }
    // Illuminated contacts down the spine.
    for (let k = 0; k <= 64; k++) {
      const y = -h + (2 * h * k) / 64;
      line(
        [point(x - edge, y, -w), point(x + edge, y, -w)],
        rgba(border, k % 8 === 0 ? 0.96 : random() * 0.46),
        k % 8 === 0 ? 1.1 : 0.4,
      );
    }
    for (let j = 0; j < 4; j++) dot(ctx, face[j], focused ? 1.85 : 1.1, rgba(border, 1));
    ctx.shadowBlur = (focused || hot ? 11 : 5) * dpr;
    line([...face, face[0]], rgba(color, focused || hot ? 0.96 : 0.5), focused || hot ? 1.6 : 0.85);
    if (focused || hot) {
      const corners = rect(x + edge, -h - 0.059, -w - 0.09, h * 2 + 0.118, w * 2 + 0.18);
      for (let j = 0; j < 4; j++) {
        const start = corners[j];
        const part = (end) => end.map((v, k) => start[k] + (v - start[k]) * kScale(end));
        const kScale = (end) =>
          Math.min(0.23, Math.max(6, scale * 0.115) / Math.hypot(end[0] - start[0], end[1] - start[1]));
        line([part(corners[(j + 1) % 4]), start, part(corners[(j + 3) % 4])], rgba(border, 1), 1.8);
      }
    }
    ctx.restore();
    shapes.push({
      i,
      face,
      back,
      center,
      top: Math.min(...face.map((p) => p[1])),
      bottom: Math.max(...face.map((p) => p[1])),
    });
  }
  // In a block the two additions are visible as bypasses. Q, K and V share
  // a column, while each of the eight blue strips carries one head's output.
  const opSizes = [0.65, 1.08, 1.15, 0.65, 1.06, 0.94, 0.65];
  function opSheet(i, x, color) {
    const h = opSizes[i],
      w = i === 4 || i === 5 ? 0.68 : 0.52;
    const active = data.index === i || hovered === i;
    const border = blend(color, white, 0.39);
    const center = point(x, 0, 0);
    const face = rect(x + 0.05, -h, -w, h * 2, 2 * w),
      back = rect(x - 0.05, -h, -w, h * 2, 2 * w);
    glow(ctx, center, 0.72 * scale, color, active ? 0.21 : 0.11, 1.68);
    const rows = data.sections[i];
    let y = -h;
    const gap = i === 2 ? 0.072 : 0.12;
    const space = 2 * h - (rows.length - 1) * gap;
    const total = rows.reduce((n, group) => n + group.length, 0);
    const max = Math.max(...rows.flatMap((group) => Array.from(group, Math.abs))) || 1;
    for (let j = 0; j < rows.length; j++) {
      const v = rows[j];
      const height = (space * v.length) / total;
      const off = i === 2 && data.off[j];
      const tone = off
        ? [96, 102, 115]
        : i === 1
          ? [color, [79, 177, 254], [130, 136, 247]][j]
          : i === 4 && j
            ? [237, 127, 226]
            : color;
      const edge = blend(tone, white, 0.32);
      const f = rect(x + 0.05, y, -w, height, 2 * w);
      const b = rect(x - 0.05, y, -w, height, 2 * w);
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.shadowBlur = dpr * (active ? 12 : 6);
      ctx.shadowColor = rgba(tone, 0.75);
      line(b, rgba(tone, 0.69), 0.9, rgba(tone, 0.18));
      for (const k of [0, 3]) {
        const q = (k + 1) % 4;
        line([b[k], b[q], f[q], f[k]], rgba(edge, 0.68), 0.9, rgba(tone, 0.27));
      }
      line(f, rgba(edge, active ? 1 : 0.8), active ? 1.5 : 1, rgba(tone, 0.21));
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = 'lighter';
      const cols = v.length === 172 ? (i === 4 ? 20 : 12) : 8;
      const dy = (height - 0.018) / Math.ceil(v.length / cols),
        dz = (2 * w - 0.034) / cols;
      for (let k = 0; k < v.length; k++) {
        const a = y + 0.009 + Math.floor(k / cols) * dy,
          b = -w + 0.017 + (k % cols) * dz;
        const fraction = Math.sqrt(Math.abs(v[k]) / max);
        const tile = rect(x + 0.05, a + 0.05 * dy, b + 0.06 * dz, dy * 0.9, dz * 0.88);
        line(tile, rgba(tone, 0.3), 0.45, rgba(tone, 0.055 + 0.6 * fraction));
        if (v.length <= 64)
          dot(ctx, point(x + 0.05, a + dy / 2, b + dz / 2), 0.75, rgba(edge, 0.4 + 0.5 * fraction));
      }
      for (const corner of f) dot(ctx, corner, 1.25, rgba(edge, 0.93));
      ctx.restore();
      y += height + gap;
    }
    if (active) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      line(
        rect(x + 0.05, -h - 0.07, -w - 0.12, h * 2 + 0.14, w * 2 + 0.24),
        rgba(border, 0.94),
        1,
        'transparent',
      );
      ctx.restore();
    }
    shapes.push({
      i,
      face,
      back,
      center,
      top: Math.min(...face.map((p) => p[1])),
      bottom: Math.max(...face.map((p) => p[1])),
    });
  }
  function residual(from, to, side, tint) {
    const makePath = (offset) => {
      const path = [];
      for (let j = 0; j <= 40; j++) {
        const t = j / 40;
        const lift = (1 - (1 - 2 * t) ** 6) ** 0.5;
        path.push(point(from + (to - from) * t, side * (0.65 + (1 + offset) * lift), 0));
      }
      return path;
    };
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.shadowBlur = 6 * dpr;
    ctx.shadowColor = rgba(tint, 0.9);
    const curve = makePath(0);
    line(curve, rgba(tint, 0.83), 1.2);
    for (const offset of [-0.043, 0.043]) line(makePath(offset), rgba(tint, 0.38), 0.65);
    ctx.restore();
    fibers.push({
      i: side < 0 ? 3 : 6,
      points: curve.filter((_, j) => j % 2 === 0),
      offset: 0,
      speed: 0.42,
      strong: true,
      color: tint,
    });
    const target = curve.at(-1);
    const rad = Math.max(5, Math.min(11, scale * 0.115));
    dot(ctx, target, rad + 1, rgba(tint, 0.96));
    dot(ctx, target, rad, '#121822');
    for (let j = 0; j <= 1; j++) {
      const a = target.slice(),
        b = target.slice();
      a[j] -= rad * 0.55;
      b[j] += rad * 0.55;
      line([a, b], rgba(tint, 1), 1.45);
    }
    if (showLabels && W > 610) {
      const [x, y] = curve[20];
      label(x, y, 'Residual add', rgba(tint, 1), 'skip', null, '');
    }
  }
  function contact(channel, slot, pole) {
    if (pole) return [0, 0];
    // A deterministic attachment for each of the 64 residual coordinates.
    const id = (channel * (slot * 4 + 9) + 13 * slot) % 64;
    if (data.open) return [(((id >> 3) - 3.5) * opSizes[slot - 1]) / 4, ((id % 8) - 3.5) * 0.122];
    return [((id >> 3) - 3.5) * 0.267, ((id % 8) - 3.5) * 0.145];
  }
  function connect(i, a, b, left, right) {
    const pole = i === 0 || i === 7;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const gradient = ctx.createLinearGradient(...point(a, 0, 0), ...point(b, 0, 0));
    gradient.addColorStop(0, rgba(left, 1));
    gradient.addColorStop(1, rgba(right, 1));
    const active = i === data.index || i === data.index + 1;
    const lines = data.open ? 64 : pole ? 144 : 88;
    for (let c = 0; c < lines; c++) {
      const [y1, z1] = contact(c, i, i === 0),
        [y2, z2] = contact(c, i + 1, i === 7);
      const points = [];
      const bend = (random() - 0.5) * 0.35;
      const energy = Math.min(
        1,
        Math.abs(data.vectors[Math.max(0, i - 1)][c % 64]) / data.rms[Math.max(0, i - 1)],
      );
      for (let j = 0; j <= 20; j++) {
        const t = j / 20,
          v = t * t * (3 - 2 * t);
        points.push(
          point(a + (b - a) * t, y1 + (y2 - y1) * v + Math.sin(Math.PI * t) * bend, z1 + (z2 - z1) * v),
        );
      }
      ctx.globalAlpha = (0.07 + random() * 0.25 + energy * 0.08) * (active ? 1.33 : 1);
      line(points, gradient, 0.32 + random() * 0.53);
      if (c % 7 === 0) {
        ctx.globalAlpha *= 0.19;
        line(points, gradient, 3.6);
      }
      ctx.globalAlpha = 1;
      const t = random();
      if (random() > 0.25) {
        const p = points[Math.round(t * 20)];
        const tint = blend(left, right, t);
        const r = random() ** 3 * 1.15 + 0.32;
        dot(ctx, p, r, rgba(tint, 0.38 + random() * 0.59));
        if (r > 1) glow(ctx, p, 4.5, tint, 0.36);
      }
      if (c % 4 === 0)
        fibers.push({
          points,
          offset: random(),
          speed: 0.15 + random() * 0.36,
          i,
          color: blend(left, right, 0.5),
          strong: c % 12 === 0,
        });
    }
    ctx.restore();
  }
  function endpoint(x, color) {
    const p = point(x, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, p, scale * 0.68, color, 0.15);
    glow(ctx, p, scale * 0.35, color, 0.58);
    glow(ctx, p, scale * 0.4, color, 0.69, 0.073);
    glow(ctx, p, scale * 0.145, color, 0.92);
    dot(ctx, p, Math.max(2.7, scale * 0.046), 'white');
    ctx.restore();
    return p;
  }
  function label(x, y, text, color, cls, index, where) {
    const el = document.createElement(index === null ? 'span' : 'button');
    el.className = 'spatial ' + cls + ' ' + where;
    el.textContent = text;
    el.style.cssText = 'left:' + x + 'px;top:' + y + 'px;--ink:' + color;
    if (index !== null) {
      el.dataset.do = 'select-node';
      el.dataset.value = index;
      el.title = data.names[index];
    }
    labels.append(el);
    return el;
  }
  function draw() {
    if (!data || !W || !H) return;
    dirty = false;
    seed = 1845;
    fibers = [];
    shapes = [];
    ctx.clearRect(0, 0, W, H);
    co = Math.cos(yaw);
    si = Math.sin(yaw);
    up = Math.cos(pitch);
    tilt = Math.sin(pitch);
    const small = W < 670;
    scale =
      (data.open
        ? Math.min(W / 8.82, (H - (small ? 40 : 57)) / 4.45)
        : Math.min(W / 9.15, (H - (small ? 64 : 86)) / 3.58)) * zoom;
    scale = Math.max(12, scale);
    origin = [W / 2 - scale * 0.142 + pan[0], H / 2 + pan[1] + (small ? 0 : 2)];
    const X = data.open
      ? [null, -4, -2.63, -1.17, 0, 1.16, 2.59, 3.94, null]
      : [-4.6, -3.23, -2.04, -1.02, 0, 1.02, 2.04, 3.23, 4.6];
    const colors = data.colors.map(rgb);
    for (let i = 0; i < 7; i++) {
      glow(ctx, point(X[i + 1], 0, 0), scale * 1.23, colors[i], 0.075, 1.64);
    }
    labels.replaceChildren();
    if (data.open) {
      residual(X[1], X[4], -1, colors[0]);
      residual(X[4], X[7], 1, colors[6]);
    }
    const order = Array.from({ length: 8 }, (_, i) => i);
    if (si < 0) order.reverse();
    for (const i of order) {
      if (!data.open || (i > 0 && i < 7))
        connect(i, X[i], X[i + 1], colors[Math.max(0, i - 1)], colors[Math.min(6, i)]);
      const j = si >= 0 ? i : i - 1;
      if (j >= 0 && j <= 6) (data.open ? opSheet : sheet)(j, X[j + 1], colors[j], data.vectors[j]);
    }
    const ends = data.open ? [] : [endpoint(X[0], colors[0]), endpoint(X[8], colors[6])];
    if (!showLabels) return;
    for (let i = 0; i < ends.length; i++) {
      const [x, y] = ends[i];
      if (x < 0 || x > W) continue;
      label(
        Math.max(33, Math.min(W - 33, x)),
        y + (small ? 17 : 24),
        data.ends[i],
        data.colors[i * 6],
        'pole',
        null,
        '',
      );
    }
    // Keep adjacent labels separated even when seen almost end-on.
    const placed = [];
    for (const s of [...shapes].sort((a, b) => (b.i === data.index) - (a.i === data.index))) {
      const i = s.i,
        x = s.center[0];
      const text = small ? data.short[i] : data.names[i];
      let below = data.open ? i < 3 : i !== 0 && i !== 6;
      if (small && !data.open) below = i % 2 === 1;
      if (data.open && i === 3) below = true;
      const y = below ? s.bottom + 13 : s.top - 13;
      if (x < 20 || x > W - 20 || y < 17 || y > H - 18) continue;
      if (placed.some((p) => Math.abs(p.x - x) < (small ? 34 : 65) && Math.abs(p.y - y) < 27)) continue;
      placed.push({ x, y });
      label(
        x,
        y,
        text,
        data.colors[i],
        'sheet-name' + (i === data.index ? ' current' : ''),
        i,
        below ? 'below' : 'above',
      );
    }
  }
  function animate(t) {
    frame = 0;
    if (!data || document.hidden || !canvas.offsetWidth) return;
    if (dirty) draw();
    if (t - last > 30 || last === -1) {
      last = t;
      light.clearRect(0, 0, W, H);
      light.globalCompositeOperation = 'lighter';
      for (const f of fibers) {
        const isTraveling = data.playing && data.index + 1 === f.i && f.strong;
        const u =
          (isTraveling
            ? Math.max(0, Math.min(0.9999, (t - data.started) / data.duration))
            : (t * 0.001 * f.speed + f.offset) % 1) * 20;
        const k = Math.floor(u);
        const p = f.points[k].map((n, j) => n + (f.points[k + 1][j] - n) * (u - k));
        const strength = (f.strong ? 0.97 : 0.58) * Math.min(1, u / 2, (20 - u) / 2);
        if (f.strong) glow(light, p, isTraveling ? 13 : 4.5, f.color, (isTraveling ? 0.92 : 0.43) * strength);
        if (isTraveling) dot(light, p, 1.8, rgba(white, strength));
        dot(light, p, f.strong ? 1.18 : 0.72, rgba(f.color, strength));
      }
    }
    if (!reduce.matches) frame = requestAnimationFrame(animate);
  }
  function update() {
    dirty = true;
    last = -1;
    if (!frame) frame = requestAnimationFrame(animate);
  }
  function resize() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    dpr = Math.min(2.5, Math.max(1.5, window.devicePixelRatio));
    for (const c of [ctx, light]) {
      c.canvas.width = Math.round(W * dpr);
      c.canvas.height = Math.round(H * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    update();
  }
  new ResizeObserver(resize).observe(canvas);
  document.addEventListener('visibilitychange', update);
  reduce.addEventListener('change', update);
  const pointers = new Map();
  let dragged, panMode, gap;
  function hit(e) {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left,
      y = e.clientY - r.top;
    for (let i = shapes.length - 1; i >= 0; i--) {
      const s = shapes[i];
      for (const vertices of [s.face, s.back]) {
        let inside = false;
        for (let j = 0, k = 3; j < 4; k = j++) {
          const [a, b] = vertices[j],
            [c, d] = vertices[k];
          if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside;
        }
        if (inside) return s.i;
      }
    }
    return -1;
  }
  function clearHover() {
    hint.hidden = true;
    canvas.style.cursor = '';
    if (hovered !== -1) {
      hovered = -1;
      update();
    }
  }
  function distance() {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  function changeZoom(z) {
    zoom = Math.min(3.5, Math.max(0.42, z));
    events.zoom(zoom);
    update();
  }
  canvas.onpointerdown = (e) => {
    clearHover();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragged = pointers.size > 1;
    panMode = e.shiftKey || e.button !== 0;
    if (dragged) gap = distance();
    canvas.style.cursor = 'grabbing';
  };
  canvas.onpointermove = (e) => {
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType !== 'mouse') return;
      const i = hit(e);
      if (i < 0) {
        clearHover();
        return;
      }
      if (hovered !== i) {
        hovered = i;
        update();
      }
      canvas.style.cursor = 'pointer';
      hint.hidden = false;
      hint.textContent = data.tips[i];
      hint.style.left = Math.max(8, Math.min(W - hint.offsetWidth - 8, e.offsetX + 15)) + 'px';
      hint.style.top = Math.max(8, e.offsetY - hint.offsetHeight - 14) + 'px';
      return;
    }
    const p = pointers.get(e.pointerId);
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (!dragged && Math.hypot(dx, dy) < 4) return;
    dragged = true;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) {
      const d = distance();
      if (gap > 0) changeZoom((zoom * d) / gap);
      gap = d;
    } else if (panMode) {
      pan = [pan[0] + dx, pan[1] + dy];
    } else {
      yaw += dx * 0.007;
      pitch = Math.max(-1.38, Math.min(1.38, pitch + dy * 0.007));
    }
    update();
  };
  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId);
    if (!dragged && e.button === 0) {
      const i = hit(e);
      if (i >= 0) events.pick(i);
    }
    clearHover();
  };
  canvas.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
    clearHover();
  };
  canvas.onpointerleave = clearHover;
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onwheel = (e) => {
    e.preventDefault();
    changeZoom(zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.008 : 0.0016)));
    clearHover();
  };
  return {
    play(on, duration) {
      if (data) {
        data.playing = on;
        data.duration = duration;
        data.started = performance.now();
      }
    },
    set(next) {
      next.started = performance.now();
      data = next;
      data.rms = data.vectors.map((v) => Math.sqrt(v.reduce((a, x) => a + x * x, 0) / v.length) || 1);
      clearHover();
      update();
    },
    labels() {
      showLabels = !showLabels;
      update();
      return showLabels;
    },
    zoom(dir) {
      changeZoom(zoom * (dir > 0 ? 1.16 : 1 / 1.16));
    },
    reset() {
      yaw = 0.52;
      pitch = 0.24;
      pan = [0, 0];
      changeZoom(1);
    },
  };
}
