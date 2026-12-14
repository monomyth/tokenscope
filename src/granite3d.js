// The surface of each sheet is a live texture. Its upper 16 rows are 128 RMS
// bins of layer output. The lower five rows are 40 measured attention peaks.
function graniteWorld(host, pick, onCamera) {
  const T = THREE,
    canvas = host.querySelector('canvas'),
    labels = host.querySelector('.g-labels');
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!gl) {
    labels.textContent = 'WebGL2 unavailable. Measurements are in the inspector.';
    return { update() {}, dispose() {}, home() {}, zoom() {} };
  }
  const renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(18, 1, 0.02, 130);
  const ray = new T.Raycaster(),
    cursor = new T.Vector3(),
    pt = new T.Vector3();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const overview = new T.Group(),
    detail = new T.Group();
  scene.add(overview, detail);
  let width = 0,
    height = 0,
    dpr = 1,
    raf = 0,
    disposed = false,
    selectedIndex = 19,
    head = 0,
    deep = false,
    live = false;
  let angle = 0.43,
    tilt = 0.2,
    zoom = 1,
    hover = -1,
    dirty = true,
    last = 0,
    motion = null;
  const pos = (i) => (i - 19.5) * 0.225;
  const sheets = [],
    cells = [],
    marks = [],
    cellTargets = [];
  const color = (i) => {
    const f = (i / 39) * 4,
      k = Math.min(3, Math.floor(f)),
      mix = f - k;
    const palette = [
      [0.24, 0.93, 0.83],
      [0.19, 0.74, 1],
      [0.46, 0.45, 1],
      [0.85, 0.42, 0.98],
      [1, 0.69, 0.37],
    ];
    return palette[k].map((v, j) => v * (1 - mix) + mix * palette[k + 1][j]);
  };
  const vectors = (c) => new T.Vector3(...c);
  function texture(w, h) {
    const map = new T.DataTexture(new Uint8Array(w * h * 4), w, h, T.RGBAFormat, T.UnsignedByteType);
    map.minFilter = map.magFilter = T.NearestFilter;
    map.needsUpdate = true;
    return map;
  }
  const image = texture(8, 21 * 40);
  const clock = { value: 0 };
  const sharedVertex = `varying vec2 st;
    void main(){st=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
  function material(tex, idx, col, overview) {
    return new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      blending: T.AdditiveBlending,
      uniforms: {
        img: { value: tex },
        index: { value: idx },
        ink: { value: vectors(col) },
        selectedIndex: { value: 0 },
        time: clock,
        overview: { value: overview },
        bypass: { value: 0 },
      },
      vertexShader: sharedVertex,
      fragmentShader: `
        varying vec2 st;uniform sampler2D img;uniform vec3 ink;uniform float index,selectedIndex,time,bypass;uniform bool overview;
        void main(){
          vec2 dist=min(st,1.-st)/max(fwidth(st),vec2(.00001));
          float rim=1.-smoothstep(.1,1.2,min(dist.x,dist.y));
          if(bypass>.5){
            float diag=1.-smoothstep(.006,.021,abs(st.x+st.y-1.));
            gl_FragColor=vec4(1.,.37,.22,.09+.78*diag+.85*rim);
          }else if(overview){
            vec2 uv=vec2(st.x,(st.y+index)/40.);
            vec4 px=texture2D(img,uv);
            float e=px.r;
            vec2 t=st*vec2(8.,21.);
            vec2 cell=abs(fract(t)-.5)*2.;
            float inside=1.-smoothstep(.78,.99,max(cell.x,cell.y));
            float dotSize=1.-smoothstep(.11,.48,length(cell));
            float line=1.-smoothstep(.02,.085,abs(t.y-16.));
            float head=step(16.,t.y);
            float phase=abs(fract(time*.18-index*.025)-.5);
            float energy=(.032+.24*e*inside+.38*dotSize*e+rim*.49+.28*line);
            float pulse=1.-smoothstep(.0,.07,phase);
            vec3 tone=mix(ink,vec3(.86,1.,1.),.17*e+.17*head);
            gl_FragColor=vec4(tone,energy*(1.03+selectedIndex*1.5+pulse*.53));
          }else{
            vec4 px=texture2D(img,st);
            vec3 shade=mix(vec3(.65,.44,1.),vec3(.26,1.,.84),step(.5,px.r));
            gl_FragColor=vec4(shade*(.2+.96*px.g)+ink*(rim*.8+.05),.74+.21*selectedIndex);
          }
        }`,
    });
  }
  function face(parent, p, w, h, mat) {
    const o = new T.Mesh(new T.PlaneGeometry(w, h), mat);
    o.rotation.y = Math.PI / 2;
    o.position.set(...p);
    parent.add(o);
    return o;
  }
  function mark(title, p, col, kind, id) {
    const el = document.createElement(id == null ? 'span' : 'button');
    el.textContent = title;
    el.className = 'g-mark ' + kind;
    el.style.setProperty('--tone', 'rgb(' + col.map((v) => Math.round(v * 255)) + ')');
    if (id != null) {
      el.onclick = () => pick('layer', id);
      el.title = 'Open layer ' + (id + 1);
    }
    labels.append(el);
    marks.push({ p, el, id, detail: kind.startsWith('part') });
    return el;
  }
  const uniforms = Object.fromEntries(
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
  const g = makeNetworkMesh(T, uniforms);
  for (let i = 0; i < 40; i++) {
    const col = color(i);
    const o = face(overview, [pos(i), 0, 0], 1.45, 2.78, material(image, i, col, true));
    o.userData.index = i;
    sheets.push(o);
    if (i % 5 === 4 || i === 0) mark('L' + (i + 1), [pos(i), -1.68, 0], col, 'depth', i);
  }
  // Sparse links make direction and depth readable. They are decorative.
  for (const end of [-1, 1]) {
    const x = end * 5.65,
      tint = color(end === 1 ? 39 : 0);
    g.spark([x, 0, 0], tint, 31, 1.4);
    g.glow([x, 0, 0], tint, 0.47, 0.47, 0.54);
    g.glow([x, 0, 0], tint, 0.61, 0.03, 0.72);
    for (let j = 0; j < 65; j++) {
      const a = [x, 0, 0],
        b = [end * 4.82, 1.34 * (2 * g.rand() - 1), 1.35 * (g.rand() - 0.5)];
      g.path(end === 1 ? b : a, end === 1 ? a : b, tint, tint, 0.82, 0.54, -1, g.rand() * 0.34 - 0.17);
    }
  }
  for (let j = 0; j < 23; j++) {
    const y = (g.rand() - 0.5) * 2.8,
      z = (g.rand() - 0.5) * 1.46;
    g.wire(
      [-4.85, y, z],
      [-1.85, y + 0.21, z],
      [1.9, y - 0.21, z],
      [4.85, y, z],
      color(0),
      color(39),
      0.7,
      0.24,
      -1,
    );
  }
  overview.add(g.finish().group);
  const tag = mark('Layer 20', [0, 1.72, 0], [0.73, 0.9, 1], 'selected-layer', null);
  tag.style.pointerEvents = 'auto';
  tag.onclick = () => pick('layer', selectedIndex);
  const outline = makeNetworkMesh(T, uniforms);
  outline.frame([0, 0, 0], [0.053, 2.84, 1.51], [0.8, 0.96, 1], -1, 0.88);
  outline.glow([0, 0, 0], [0.28, 0.6, 1], 0.65, 2, 0.25);
  const highlight = outline.finish().group;
  overview.add(highlight);
  const banks = makeNetworkMesh(T, uniforms);
  // 8 groups sharing K/V, 5 distinct query heads in each group. Each
  // mini-panel contains the actual 8 x 8 output of a single attention head.
  const headMaps = Array.from({ length: 40 }, () => texture(8, 8));
  const gate = texture(64, 128),
    residual = texture(40, 64);
  const positions = [];
  for (let i = 0; i < 40; i++) {
    const group = Math.floor(i / 5),
      row = i % 5;
    const p = [-4.53 + group * 0.7, 1.18 - row * 0.585, 0];
    const col = color(2 + group * 3);
    const mat = material(headMaps[i], i, col, false);
    const mesh = face(detail, p, 0.68, 0.46, mat);
    mesh.userData.index = i;
    cells.push(mesh);
    cellTargets.push(mesh);
    positions.push(p);
    banks.frame(p, [0.078, 0.46, 0.68], col, i, 0.71);
    banks.glow(p, col, 0.45, 0.38, 0.19, i);
    banks.path(p, [1.56, p[1], p[2] + 0.09 * group], col, color(25), 0.77, 0.31, i, (row - 2) * 0.11);
    if (row === 4) mark('KV' + (group + 1), [p[0], -1.66, p[2]], col, 'part kv', null);
  }
  const markHead = mark('H1', [0, 0, 0], [0.69, 1, 0.94], 'part selected-head', null);
  for (const [p, w, h, tex, title, idx] of [
    [[1.65, 0, 0], 1.85, 3.16, gate, 'SwiGLU · 8,192', 29],
    [[4.33, 0, 0], 1.58, 2.6, residual, 'Output · 2,560', 39],
  ]) {
    const col = color(idx);
    const mesh = face(detail, p, w, h, material(tex, idx, col, false));
    mesh.userData.kind = tex === gate ? 'ff' : 'res';
    cellTargets.push(mesh);
    banks.frame(p, [0.065, h, w], col, -1, 0.87);
    banks.glow(p, col, 1.19, 2.09, 0.21);
    mark(title, [p[0], -1.82, p[2]], col, 'part bank', null);
  }
  for (let j = 0; j < 70; j++) {
    const y = (banks.rand() - 0.5) * 2.88;
    banks.path(
      [1.71, y, banks.rand() - 0.5],
      [4.29, y * 0.73, banks.rand() - 0.5],
      color(28),
      color(39),
      0.88,
      0.51,
      -1,
      banks.rand() - 0.5,
    );
  }
  const beam = makeNetworkMesh(T, uniforms);
  beam.frame([0, 0, 0], [0.128, 0.51, 0.77], [0.8, 1, 1], -1, 1);
  beam.glow([0, 0, 0], [0.35, 1, 0.79], 0.46, 0.36, 0.5);
  const focus = beam.finish().group;
  detail.add(focus, banks.finish().group);

  let lastPeer = null,
    lastPeerData = null,
    lastUnit = null,
    lastSummary = null,
    lastDetail = null;
  function upload(map, values, reference) {
    const pixels = map.image.data;
    if (!values) {
      pixels.fill(0);
      map.needsUpdate = true;
      return;
    }
    let sum = 0;
    for (const x of values) sum += x * x;
    let refSum = 0;
    if (reference) for (const x of reference) refSum += x * x;
    const scale = 110 / (Math.sqrt(Math.max(sum, refSum) / values.length) || 1);
    for (let n = 0; n < values.length; n++) {
      pixels[4 * n] = values[n] >= 0 ? 255 : 0;
      pixels[4 * n + 1] = Math.min(255, Math.abs(values[n]) * scale);
      pixels[4 * n + 3] = 255;
    }
    map.needsUpdate = true;
  }
  // A head has 64 signed outputs. Height is relative to the strongest
  // coordinate, with negative values extruded below the shared plane.
  const headLabels = Array.from({ length: 8 }, (_, i) =>
    mark('', [-3.08, (3.5 - i) * 0.52, 0], [0.52, 0.99, 0.87], 'solo-source', null),
  );
  const title64 = mark('64 head outputs', [2.74, 1.78, 0], [0.82, 0.86, 1], 'solo-title', null);
  const titleSources = mark('Top attention', [-3.8, 2.24, 0], [0.81, 0.89, 0.99], 'solo-title', null);
  let solo = false,
    soloMesh = null,
    soloStamp = null,
    soloHead = -1;
  function unitView(full, sample) {
    const base = Math.floor(sample.unit / 64) * 64;
    const values = full.ff.subarray(base, base + 64);
    const peak =
      Math.max(...values.map(Math.abs), ...(sample.peer?.ff.subarray(base, base + 64).map(Math.abs) || [])) ||
      1;
    const b = makeNetworkMesh(T, uniforms);
    headLabels.forEach((el) => (el.textContent = ''));
    title64.textContent = 'N' + sample.unit + ' = ' + full.ff[sample.unit].toPrecision(4);
    titleSources.textContent = 'Units ' + base + '–' + (base + 63);
    for (let i = 0; i < 64; i++) {
      const x = ((i % 16) - 7.5) * 0.6,
        z = (Math.floor(i / 16) - 1.5) * 0.83;
      const v = values[i],
        chosen = base + i === sample.unit,
        muted = sample.offLayer || sample.neurons?.includes(base + i);
      const height = 0.014 + (1.54 * Math.abs(v)) / peak,
        center = [x, ((v < 0 ? -1 : 1) * height) / 2, z];
      const ink = muted ? '#ff8066' : v >= 0 ? '#60eaca' : '#b392ff';
      const dim = [0.4, height, 0.53];
      b.box(center, dim, ink, 0.52, -1, 0);
      b.frame(center, dim, ink, -1, 0.81);
      if (chosen) {
        b.frame([x, 0, z], [0.55, 0.08, 0.74], muted ? '#ff7155' : '#ffffff', -1, 1);
        b.line([x, -1.83, z], [x, 1.83, z], muted ? '#ff7155' : '#ffffff', 0.74);
        b.glow(center, ink, 0.48, 0.94, 0.28);
      }
      b.target(
        center,
        [0.48, Math.max(0.12, height), 0.6],
        -1,
        () => [],
        () => pick('unit', base + i),
        { coord: base + i, value: v, unit: true },
      );
    }
    b.frame([0, 0, 0], [9.72, 0.01, 3.47], [0.4, 0.59, 0.72], -1, 0.58);
    soloMesh = b.finish();
    scene.add(soloMesh.group);
  }
  function headView(full, h, sample) {
    if (soloMesh) {
      scene.remove(soloMesh.group);
      soloMesh.group.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      soloMesh = null;
    }
    if (!full) return;
    if (sample.unit != null) {
      unitView(full, sample);
      return;
    }
    const b = makeNetworkMesh(T, uniforms);
    const n = sample.position + 1;
    const w = full.weights.subarray(h * n, (h + 1) * n);
    const top = sorted(w).slice(0, 8);
    title64.textContent = '64 head outputs';
    titleSources.textContent = sample.offHead ? 'Before mask' : 'Top attention';
    const a = full.heads.subarray(h * 64, h * 64 + 64);
    const max =
      Math.max(
        ...a.map(Math.abs),
        ...(sample.peer?.heads.subarray(h * 64, h * 64 + 64).map(Math.abs) || []),
      ) || 1;
    const col = color(h);
    const pole = [-0.45, 0, 0];
    for (let j = 0; j < 8; j++) {
      const which = top[j],
        el = headLabels[j];
      const y = (3.5 - j) * 0.5;
      if (which === undefined) {
        el.textContent = '';
        continue;
      }
      const pctOf = w[which];
      const name = gWord(sample.pieces[which]);
      el.textContent =
        '#' + which + ' ' + (name.length > 13 ? name.slice(0, 12) + '…' : name) + '  ' + pct(pctOf);
      if (onCamera) el.textContent = '#' + which + ' ' + name.slice(0, 6) + ' ' + pct(pctOf);
      el.title = name + ' · ' + (100 * pctOf).toPrecision(5) + '%';
      const left = [-2.99, y, 0.14 * Math.cos(j)];
      b.glow(left, color(0), 0.33, 0.23, 0.32);
      b.spark(left, color(0), 6 + Math.sqrt(pctOf) * 18, 1.3);
      const width = Math.sqrt(pctOf / Math.max(0.0001, w[top[0]]));
      for (let k = 0; k < 1 + Math.floor(width * 15); k++) {
        const bias = (k - 7 * width) * 0.013;
        b.path(
          [left[0], y + bias, left[2]],
          pole,
          color(0),
          col,
          0.95 + width,
          0.44 + width * 0.3,
          -1,
          bias * 2,
        );
      }
    }
    b.glow(pole, col, 0.79, 0.93, 0.49);
    b.spark(pole, col, 22, 1.25);
    for (let j = 0; j < 5; j++)
      b.ring([pole[0] + 0.073 * (j - 2), 0, 0], 0.39 + 0.05 * j, col, 0.81, -1, 0.21 + 0.16 * j);
    for (let i = 0; i < 64; i++) {
      const x = 1 + (i % 8) * 0.454,
        z = (Math.floor(i / 8) - 3.5) * 0.41;
      const height = a[i] === 0 ? 0.008 : 0.04 + (1.3 * Math.abs(a[i])) / max;
      const p = [x, ((a[i] >= 0 ? 1 : -1) * height) / 2, z];
      const ink = a[i] === 0 ? '#643227' : a[i] >= 0 ? '#5aedd0' : '#ae82ff';
      const dims = [0.29, height, 0.29];
      b.box(p, dims, ink, 0.25 + (0.7 * height) / 1.34, -1, 0);
      b.frame(p, dims, ink, -1, 0.7);
      if (a[i] !== 0) b.spark([x, 2 * p[1], z], ink, 5, 0.82);
      b.target(
        p,
        dims,
        -1,
        () => [],
        () => pick('coordinate', h * 64 + i),
        { coord: i, value: a[i] },
      );
      if (!sample.offHead && i % 8 === 0) b.path(pole, [x, 0, z], col, ink, 0.87, 0.55, -1);
    }
    b.frame([2.59, 0, 0], [3.69, 0.012, 3.24], [0.48, 0.65, 0.75], -1, 0.55);
    soloMesh = b.finish();
    scene.add(soloMesh.group);
  }
  function change(data, full, layer, h, opened, metric, inspect, sample) {
    const switching = solo !== inspect || (lastUnit == null) != (sample.unit == null);
    const peerChanged = sample.peer !== lastPeer,
      dataChanged = sample.peerData !== lastPeerData;
    const unitChanged = lastUnit !== sample.unit;
    lastUnit = sample.unit;
    lastPeer = sample.peer;
    lastPeerData = sample.peerData;
    for (let i = 0; i < 40; i++) {
      sheets[i].material.uniforms.bypass.value = sample.disabled?.includes(i) ? 1 : 0;
      cells[i].material.uniforms.bypass.value = sample.offLayer || sample.muted?.includes(i) ? 1 : 0;
    }
    solo = inspect;
    if (solo) {
      if (switching) {
        angle = 0.25;
        tilt = 0.33;
        zoom = 1;
        motion = null;
      }
      if (full !== soloStamp || soloHead !== h || switching || peerChanged || unitChanged) {
        headView(full, h, sample);
        soloStamp = full;
        soloHead = h;
      }
      if (soloMesh) soloMesh.group.visible = true;
      overview.visible = detail.visible = false;
      head = h;
      deep = true;
      refresh();
      return;
    }
    if (soloMesh) soloMesh.group.visible = false;

    if (opened !== deep || switching) {
      motion = reduce.matches ? null : performance.now();
      angle = opened ? 0.57 : 0.43;
      tilt = opened ? 0.16 : 0.2;
      zoom = 1;
    }
    deep = opened;
    selectedIndex = layer;
    head = h;
    overview.visible = !deep;
    detail.visible = deep;
    if (dataChanged || lastSummary !== data || image.userData.metric !== metric) {
      const dst = image.image.data;
      for (let l = 0; l < 40; l++) {
        const row = data[l],
          a = metric === 'ff' ? row.ffBins : row.bins;
        const ref = sample.peerData?.[l] || row;
        const scale =
          135 /
          Math.max(0.00001, metric === 'ff' ? Math.max(row.ffRms, ref.ffRms) : Math.max(row.rms, ref.rms));
        for (let i = 0; i < 168; i++) {
          const k = (l * 168 + i) * 4;
          dst[k] = i < 128 ? Math.min(255, a[i] * scale) : Math.sqrt(row.peak[i - 128]) * 255;
          dst[k + 3] = 255;
        }
      }
      image.userData.metric = metric;
      image.needsUpdate = true;
      lastSummary = data;
    }
    if (deep && (full !== lastDetail || peerChanged || switching)) {
      upload(gate, full?.ff, sample.peer?.ff);
      upload(residual, full?.res, sample.peer?.res);
      for (let i = 0; i < 40; i++)
        upload(
          headMaps[i],
          full?.heads.subarray(i * 64, i * 64 + 64),
          sample.peer?.heads.subarray(i * 64, i * 64 + 64),
        );
      lastDetail = full;
    }
    for (let i = 0; i < 40; i++) {
      sheets[i].position.x = pos(i) + (i === selectedIndex ? 0 : i < selectedIndex ? -0.49 : 0.49);
      if (i === selectedIndex) highlight.position.x = sheets[i].position.x;
      cells[i].material.uniforms.selectedIndex.value = i === h ? 1 : 0;
    }
    focus.position.set(...positions[h]);
    uniforms.focusId.value = deep ? h : -1;
    tag.textContent = 'Layer ' + (layer + 1);
    markHead.textContent = 'H' + (h + 1);
    refresh();
  }
  function project() {
    const scale =
      Math.max(8, Math.min(width / 12.6, onCamera ? (height - 18) / 4.2 : (height - 48) / 4.67)) * zoom;
    const radius = (0.5 * height) / Math.tan((cam.fov * Math.PI) / 360) / scale;
    cam.position.set(
      radius * Math.sin(angle) * Math.cos(tilt),
      radius * Math.sin(tilt),
      radius * Math.cos(angle) * Math.cos(tilt),
    );
    cam.aspect = width / height;
    cam.lookAt(0, 0, 0);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    uniforms.stageScale.value = radius;
    const used = [];
    for (const m of marks) {
      const el = m.el;
      if (
        solo
          ? (!el.classList.contains('solo-source') && !el.classList.contains('solo-title')) ||
            !soloStamp ||
            !el.textContent
          : el.className.includes('solo-') || deep !== m.detail
      ) {
        el.hidden = true;
        continue;
      }
      if (el === tag) m.p = [pos(selectedIndex), 1.7, 0];
      else if (el === markHead) {
        const p = positions[head];
        m.p = [p[0], p[1] + 0.32, p[2] + 0.4];
      } else if (!m.detail && m.id != null) m.p[0] = sheets[m.id].position.x;
      pt.set(...m.p).project(cam);
      const x = (1 + pt.x) * 0.5 * width,
        y = (1 - pt.y) * 0.5 * height;
      const hide =
        el !== tag &&
        el !== markHead &&
        used.some(
          ([a, b]) =>
            Math.abs(x - a) < (m.detail ? 22 : width < 600 ? 28 : 40) &&
            Math.abs(y - b) < (solo ? (onCamera ? 17 : 12) : 19),
        );
      el.hidden = hide || x < 8 || x > width - 8 || y < 6 || y > height - 5;
      if (!el.hidden) {
        el.style.left = x + 'px';
        el.style.top = y + 'px';
        used.push([x, y]);
      }
    }
    for (let i = 0; i < 40; i++)
      sheets[i].material.uniforms.selectedIndex.value = i === selectedIndex ? 1 : i === hover ? 0.54 : 0;
  }
  function schedule() {
    if (!disposed && !raf && width && height && !document.hidden) raf = requestAnimationFrame(draw);
  }
  function refresh() {
    dirty = true;
    schedule();
  }
  function draw(t) {
    raf = 0;
    if (!width || !height || disposed || document.hidden) return;
    if (!dirty && !motion && t - last < 32) {
      schedule();
      return;
    }
    last = t;
    clock.value = reduce.matches ? 0 : t * 0.001;
    uniforms.clockTime.value = clock.value;
    if (motion) {
      const u = Math.max(0, Math.min(1, (t - motion) / 370));
      (deep ? detail : overview).scale.x = 1 - 0.91 * (1 - u) ** 3;
      if (u >= 1) motion = null;
      dirty = true;
    }
    if (dirty) project();
    dirty = false;
    renderer.render(scene, cam);
    if (motion || !reduce.matches) schedule();
  }
  const size = new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    dpr = Math.min(2, Math.max(1.5, devicePixelRatio));
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    uniforms.pixelRatio.value = dpr;
    uniforms.resolution.value.set(width * dpr, height * dpr);
    refresh();
  });
  size.observe(canvas);
  document.addEventListener('visibilitychange', refresh);
  function hit(e) {
    if (!width || !height) return null;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      { x: ((e.clientX - rect.left) / width) * 2 - 1, y: 1 - ((e.clientY - rect.top) / height) * 2 },
      cam,
    );
    if (solo) {
      let closest = null,
        dist = Infinity;
      for (const target of soloMesh?.targets || []) {
        const v = ray.ray.intersectBox(target.bounds, cursor);
        if (v && v.distanceToSquared(cam.position) < dist) {
          closest = target;
          dist = v.distanceToSquared(cam.position);
        }
      }
      return closest;
    }
    const hits = ray.intersectObjects(deep ? cellTargets : sheets, false);
    if (!hits.length) return null;
    if (!deep) hits.sort((a, b) => Math.abs(a.uv.x - 0.5) - Math.abs(b.uv.x - 0.5));
    return hits[0].object.userData;
  }
  let drag,
    lock = 0;
  const tooltip = host.querySelector('.g-tip');
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = [e.clientX, e.clientY, angle, tilt];
    tooltip.hidden = true;
  };
  canvas.onpointermove = (e) => {
    if (drag) {
      angle = drag[2] - (e.clientX - drag[0]) * 0.006;
      tilt = Math.max(-1.3, Math.min(1.3, drag[3] + (e.clientY - drag[1]) * 0.007));
      onCamera?.({ angle, tilt, zoom });
      refresh();
      return;
    }
    const target = hit(e);
    canvas.style.cursor = target ? 'pointer' : 'grab';
    if (hover !== target?.index) {
      hover = target?.index ?? -1;
      refresh();
    }
    tooltip.hidden = !target;
    if (target && lastSummary) {
      tooltip.textContent = solo
        ? (target.unit ? 'Unit [' : 'Output [') + target.coord + '] ' + target.value.toPrecision(6)
        : target.kind
          ? target.kind === 'ff'
            ? 'Gated activations'
            : 'Layer output'
          : deep
            ? 'Head ' + (hover + 1) + ' · peak ' + pct(lastSummary[selectedIndex].peak[hover])
            : 'Layer ' + (hover + 1) + ' · RMS ' + lastSummary[hover].rms.toFixed(3);
      tooltip.style.left = Math.max(5, Math.min(width - tooltip.offsetWidth - 8, e.offsetX + 15)) + 'px';
      tooltip.style.top = Math.max(0, e.offsetY - 35) + 'px';
    }
  };
  canvas.onpointerup = (e) => {
    if (drag && Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) < 4) {
      const target = hit(e);
      if (target && solo) target.click();
      else if (target) pick(target.kind ? 'metric' : deep ? 'head' : 'layer', target.kind ?? target.index);
    }
    drag = null;
  };
  canvas.onpointerleave = () => {
    tooltip.hidden = true;
    hover = -1;
    refresh();
  };
  canvas.onpointercancel = () => (drag = null);
  function adjust(delta) {
    zoom = Math.min(4.8, Math.max(0.55, zoom * delta));
    refresh();
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    tooltip.hidden = true;
    if (performance.now() < lock) return;
    const target = hit(e),
      next = Math.exp(-e.deltaY * (e.ctrlKey ? 0.009 : 0.0018));
    if (!deep && target && zoom * next > 1.3 && next > 1) {
      pick('layer', target.index);
      lock = performance.now() + 440;
    } else if (deep && !solo && target?.index !== undefined && zoom * next > 1.38 && next > 1) {
      pick('head', target.index);
      lock = performance.now() + 440;
    } else if (deep && zoom * next < 0.78) {
      pick(solo ? 'layer' : 'stack', selectedIndex);
      lock = performance.now() + 440;
    } else {
      adjust(next);
      onCamera?.({ angle, tilt, zoom });
    }
  };
  return {
    update: change,
    pose: () => ({ angle, tilt, zoom }),
    sync: (pose) => {
      ({ angle, tilt, zoom } = pose);
      refresh();
    },
    home() {
      angle = solo ? 0.25 : deep ? 0.57 : 0.43;
      tilt = solo ? 0.33 : deep ? 0.16 : 0.2;
      zoom = 1;
      refresh();
    },
    zoom: adjust,
    dispose() {
      disposed = true;
      labels.replaceChildren();
      tooltip.hidden = true;
      canvas.onpointerdown =
        canvas.onpointerup =
        canvas.onpointermove =
        canvas.onpointercancel =
        canvas.onpointerleave =
        canvas.onwheel =
          null;
      cancelAnimationFrame(raf);
      size.disconnect();
      document.removeEventListener('visibilitychange', refresh);
      scene.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      for (const t of [image, ...headMaps, gate, residual]) t.dispose();
      renderer.dispose();
    },
  };
}
