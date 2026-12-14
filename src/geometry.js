// One draw call per material. All physical dimensions are in the same world
// space. Positions are independent of projection, canvas resolution and zoom.
function makeNetworkMesh(T, uniforms) {
  const group = new T.Group(),
    targets = [],
    tags = [];
  const solids = [],
    lines = [],
    sparks = [],
    fog = [],
    strands = [];
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const c = (hex) => (typeof hex === 'string' ? rgb(hex) : hex);
  const blend = (a, b, f) => c(a).map((v, i) => v + (c(b)[i] - v) * f);
  const white = [1, 1, 1];
  let seed = 4277;
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  function box(p, d, color, level = 0.5, id = -1, style = 0) {
    solids.push(...p, ...d, ...c(color), level, id, style);
  }
  function line(a, b, color, opacity, other = color, id = -1) {
    lines.push(...a, ...c(color), opacity, id, ...b, ...c(other), opacity, id);
  }
  function spark(p, color, size = 2, level = 1, id = -1) {
    sparks.push(...p, ...c(color), size, level, id, rand());
  }
  function glow(p, col, w, h, level, id = -1) {
    fog.push(...p, ...c(col), w, h, level, id);
  }
  function wire(a, via1, via2, b, color, other, width, alpha, id, speed = 1) {
    strands.push(...a, ...via1, ...via2, ...b, ...c(color), ...c(other), width, alpha, id, rand(), speed);
  }
  function path(a, b, col, col2, width, alpha, id, bend = 0, speed = 1) {
    const dx = (b[0] - a[0]) * 0.49;
    wire(
      a,
      [a[0] + dx, a[1] + bend, a[2]],
      [b[0] - dx, b[1] + bend, b[2]],
      b,
      col,
      col2,
      width,
      alpha,
      id,
      speed,
    );
  }
  function ring(p, r, color, opacity, id = -1, tilt = 0, sweep = 1, phase = 0) {
    const coord = (t) => [
      p[0] + r * Math.sin(tilt) * Math.cos(t),
      p[1] + r * Math.sin(t),
      p[2] + r * Math.cos(tilt) * Math.cos(t),
    ];
    for (let j = 0; j < 64; j++)
      line(
        coord(phase + (j * sweep * Math.PI) / 32),
        coord(phase + ((j + 1) * sweep * Math.PI) / 32),
        color,
        opacity,
        color,
        id,
      );
  }
  function frame(p, d, color, id, alpha = 0.88) {
    const corner = (n) => p.map((v, i) => v + ((n >> i) & 1 ? 0.5 : -0.5) * d[i]);
    for (let j = 0; j < 8; j++)
      for (const k of [1, 2, 4]) if (!(j & k)) line(corner(j), corner(j + k), color, alpha, color, id);
  }
  function tag(p, text, color, cls, id, action = 'select-node', value = id, offset = 0) {
    tags.push({ p, text, color, cls, id, action, value, offset });
  }
  function target(p, d, id, describe, click, metadata = {}) {
    const bounds = new T.Box3().setFromCenterAndSize(new T.Vector3(...p), new T.Vector3(...d));
    targets.push({ p, d, id, bounds, describe, click, ...metadata });
  }
  // One attribute block per instance. Straight edges and particles use
  // ordinary buffer geometry, with no CPU reprojection during orbit.
  const common = `
    uniform float clockTime,focusId,hotId,pixelRatio,stepProgress,opening,anchor,stageScale,tracking;
    uniform vec2 resolution;
    float chosen(float id){return float(abs(id-focusId)<0.1 && id>=0.);}
    float visibility(float id){return 1.-tracking*.82*(1.-chosen(id));}
    float hot(float id){return float(abs(id-hotId)<0.1 && id>=0.);}
    vec4 projectWorld(vec3 p){
      p.x=mix(anchor,p.x,opening);
      p.yz*=mix(.28,1.,opening);
      return projectionMatrix*modelViewMatrix*vec4(p,1.);
    }
  `;
  const ft = `uniform float clockTime,stepProgress,focusId,hotId,pixelRatio;`;
  function batch(data, layout, source, vs, fs, kind = 'mesh', add = true) {
    if (!data.length) return;
    const mesh = kind === 'mesh';
    const geo = mesh ? new T.InstancedBufferGeometry() : new T.BufferGeometry();
    if (source) {
      for (const key of ['position', 'uv', 'normal'])
        if (source.attributes[key]) geo.setAttribute(key, source.attributes[key]);
      geo.setIndex(source.index);
    }
    let stride = Object.values(layout).reduce((a, b) => a + b, 0),
      n = data.length / stride,
      base = 0;
    for (const [key, k] of Object.entries(layout)) {
      const arr = new Float32Array(n * k);
      for (let j = 0; j < n; j++) for (let i = 0; i < k; i++) arr[j * k + i] = data[j * stride + base + i];
      geo.setAttribute(key, mesh ? new T.InstancedBufferAttribute(arr, k) : new T.BufferAttribute(arr, k));
      base += k;
    }
    if (mesh) geo.instanceCount = n;
    const material = new T.ShaderMaterial({
      vertexShader: common + vs,
      fragmentShader: ft + fs,
      uniforms,
      transparent: true,
      blending: add ? T.AdditiveBlending : T.NormalBlending,
      side: kind === 'mesh' && add ? T.DoubleSide : T.FrontSide,
      depthWrite: false,
      depthTest: false,
      forceSinglePass: true,
    });
    const object = mesh
      ? new T.Mesh(geo, material)
      : kind === 'lines'
        ? new T.LineSegments(geo, material)
        : new T.Points(geo, material);
    object.frustumCulled = false;
    object.renderOrder = group.children.length;
    group.add(object);
  }
  function finish() {
    batch(
      fog,
      { center: 3, ink: 3, radii: 2, power: 1, idx: 1 },
      new T.PlaneGeometry(2, 2),
      `
      attribute vec3 center,ink;attribute vec2 radii;attribute float power,idx;
      varying vec2 st;varying vec3 tint;
      void main(){
        st=position.xy;vec4 p=projectWorld(center);
        p.xy+=position.xy*radii*vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
        tint=ink*power*visibility(idx)*(1.+chosen(idx)*.34+hot(idx)*.38);
        gl_Position=p;
      }`,
      `
      varying vec2 st;varying vec3 tint;
      void main(){float f=max(0.,1.-length(st)); gl_FragColor=vec4(tint,f*f*(2.-f));}
    `,
    );
    batch(
      solids,
      { center: 3, extent: 3, ink: 3, strength: 1, idx: 1, style: 1 },
      new T.BoxGeometry(),
      `
      attribute vec3 center,extent,ink;
      attribute float strength,idx,style;
      varying vec3 tone; varying vec2 coord; varying vec4 detail;varying float plane,visibilityFactor;
      void main(){
        vec3 n=abs(normal);
        coord=uv;
        float light=.68*n.z+.95*n.x+.86*n.y;
        plane=n.x;visibilityFactor=visibility(idx);
        tone=ink*light;
        detail=vec4(strength,style,chosen(idx),hot(idx));
        gl_Position=projectWorld(center+position*extent);
      }`,
      `
      varying vec3 tone;varying vec2 coord;varying vec4 detail;varying float plane,visibilityFactor;
      void main(){
        vec2 dist=min(coord,1.-coord)/max(fwidth(coord),vec2(.00001));
        float edge=1.-smoothstep(.05,1.3,min(dist.x,dist.y));
        float e=detail.x,style=detail.y;
        float bright=1.+.17*detail.z+.25*detail.w;
        float sheen=smoothstep(.16,1.,coord.y)*.19;
        vec3 col;
        float alpha;
        if(style<.5){
          vec2 q=fract(coord*vec2(3.,5.))-.5;
          float micro=1.-smoothstep(.03,.16,length(q));
          col=tone*(.17+e*.91+sheen+edge*.41+micro*.53*plane)+vec3(.25*e*e+edge*.045);
          alpha=.54+e*.22+edge*.1;
        }else if(style<1.5){
          col=tone*(.21+sheen+edge*.96);
          alpha=.36+edge*.52;
        }else if(style<2.5){
          col=tone*(.92+.32*e)+.12*e+.24*edge;
          alpha=.85;
        }else{
          col=tone*(.16+.66*e+edge*.32);
          alpha=.95;
        }
        gl_FragColor=vec4(col*bright,alpha*visibilityFactor);
      }`,
      'mesh',
      false,
    );
    batch(
      lines,
      { position: 3, ink: 3, power: 1, idx: 1 },
      null,
      `
      attribute vec3 ink;attribute float power,idx;varying vec4 tone;
      void main(){gl_Position=projectWorld(position);tone=vec4(ink,power*visibility(idx)*(.82+.54*chosen(idx)+.62*hot(idx)));}
    `,
      `varying vec4 tone;void main(){gl_FragColor=tone;}`,
      'lines',
    );
    // A screen-facing triangle strip gives subpixel-width fibers at any DPR.
    const strip = new T.PlaneGeometry(1, 1, 24, 1);
    batch(
      strands,
      { pointA: 3, c1: 3, c2: 3, pointB: 3, startInk: 3, endInk: 3, props: 4, velocity: 1 },
      strip,
      `
      attribute vec3 pointA,c1,c2,pointB,startInk,endInk;
      attribute vec4 props;attribute float velocity;
      varying vec3 tint; varying vec4 sizes;varying vec2 loc;
      void main(){
        float t=uv.x,u=1.-t;
        vec3 pt=u*u*u*pointA+3.*u*u*t*c1+3.*u*t*t*c2+t*t*t*pointB;
        vec3 dir=u*u*(c1-pointA)+2.*t*u*(c2-c1)+t*t*(pointB-c2);
        vec4 a=projectWorld(pt),b=projectWorld(pt+.015*dir);
        vec2 tangent=normalize((b.xy/b.w-a.xy/a.w)*resolution+vec2(.0000001));
        float id=props.z;
        float select=chosen(id);
        float r=props.x*pixelRatio*(1.+hot(id)*.45);
        float phase=fract(clockTime*(.12+.3*props.w)*velocity+props.w*11.);
        float pulse=1.-smoothstep(.0,.025+.022*props.w,abs(t-phase));
        float flow=(1.-smoothstep(.0,.105,abs(t-stepProgress)))*select;
        float halfWidth=max(.7,r*.55)+pixelRatio*(1.05*pulse+1.4*flow);
        float lateral=(uv.y*2.-1.)*halfWidth;
        a.xy+=vec2(-tangent.y,tangent.x)*lateral*2.*a.w/resolution;
        gl_Position=a;
        tint=mix(startInk,endInk,t);
        loc=vec2(lateral,halfWidth);
        sizes=vec4(r,props.y*visibility(id)*(1.+.6*select+.8*hot(id)),pulse,flow);
      }`,
      `
      varying vec3 tint;varying vec4 sizes;varying vec2 loc;
      void main(){
        float core=max(0.,1.-abs(loc.x)/loc.y);
        float f=sizes.y*(.72+1.68*sizes.z+1.95*sizes.w)*min(1.,sizes.x);
        gl_FragColor=vec4(tint+vec3(.28*sizes.z+.32*sizes.w),core*f);
      }`,
    );
    batch(
      sparks,
      { position: 3, ink: 3, power: 1, intensity: 1, idx: 1, seed: 1 },
      null,
      `
      attribute vec3 ink;attribute float power,intensity,idx,seed;
      varying vec3 tint;
      void main(){
        vec4 p=projectWorld(position);
        gl_Position=p;
        gl_PointSize=max(1.,power*pixelRatio*min(3.,stageScale/p.w));
        tint=ink*visibility(idx)*intensity*(1.+.26*chosen(idx)+.3*hot(idx)+.15*sin(clockTime*2.+seed*76.));
      }`,
      `
      varying vec3 tint;
      void main(){
        float r=length(gl_PointCoord-.5)*2.;
        float m=max(0.,1.-r);
        gl_FragColor=vec4(tint+vec3(.34*m*m),m*m*(3.-2.*m));
      }`,
      'points',
    );
    return { group, targets, tags };
  }
  return { box, frame, line, wire, path, ring, glow, spark, target, tag, finish, rand, blend, white };
}

function networkLayout(d, g) {
  const { box, frame, line, wire, path, ring, glow, spark, target, tag, rand, blend, white } = g;
  const { colors: C, vectors: V } = d;
  const xs = [-4.08, -2.66, -1.33, 0, 1.33, 2.66, 4.08];
  const ends = [-5.63, 5.63];
  const peak = (v) => Math.max(1e-8, ...v.map(Math.abs));
  const labelStage = (i, x, y, above) =>
    tag(
      [x, y, 0],
      d.names[i],
      C[i],
      'sheet-name ' + (above ? 'above' : 'below'),
      i,
      'select-node',
      i,
      above ? -16 : 16,
    );
  function tiles(p, h, w, values, color, id, cols = 8, max = peak(values), thick = 0.055) {
    const rows = Math.ceil(values.length / cols),
      dy = h / rows,
      dz = w / cols;
    for (let k = 0; k < values.length; k++) {
      const mag = Math.min(1, Math.abs(values[k]) / max) ** 0.68;
      const pos = [
        p[0],
        p[1] + h / 2 - (Math.floor(k / cols) + 0.5) * dy,
        p[2] + w / 2 - ((k % cols) + 0.5) * dz,
      ];
      box(pos, [thick * (0.8 + mag * 0.42), dy * 0.89, dz * 0.9], color, mag, id);
      if (mag > 0.53) spark([pos[0] + thick * 0.63, pos[1], pos[2]], color, 1.8 + 3 * mag, mag, id);
    }
  }
  function pane(p, h, w, color, id, vector, title, tip, click, cols = 8) {
    const [x, y, z] = p;
    const size = [0.092, h, w];
    box([x - 0.045, y, z], size, color, 0.4, id, 1);
    tiles([x + 0.019, y, z], h - 0.045, w - 0.045, vector, color, id, cols);
    frame(p, size, blend(color, white, 0.32), id, 0.73);
    for (const side of [-1, 1])
      for (const end of [-1, 1]) {
        const q = [x + 0.05, y + side * h * 0.5, z + end * w * 0.5];
        spark(q, color, 6, 1, id);
        line(q, [q[0], q[1] - 0.115 * side, q[2]], white, 0.86);
        line(q, [q[0], q[1], q[2] - 0.11 * end], white, 0.85);
      }
    const rows = Math.ceil(vector.length / cols);
    target(
      p,
      [0.15, h, w],
      id,
      (hit) => {
        const row = Math.min(rows - 1, Math.max(0, Math.floor((0.5 - (hit.y - y) / h) * rows)));
        const col = Math.min(cols - 1, Math.max(0, Math.floor((0.5 - (hit.z - z) / w) * cols)));
        const k = Math.min(vector.length - 1, row * cols + col);
        return [title + ' [' + k + ']', fixed(vector[k]), tip];
      },
      click,
    );
  }
  function emitter(x, color, id, text, side) {
    const p = [x, 0, 0];
    for (let n = 0; n < 3; n++)
      ring(
        [x - side * 0.045 * n, 0, 0],
        0.126 + n * 0.056,
        color,
        0.87 - n * 0.15,
        id,
        0.35 * n,
        0.82,
        n * 2,
      );
    glow(p, color, 0.64, 0.56, 0.64);
    glow(p, color, 0.8, 0.045, 0.84);
    spark(p, color, 40, 1.8, id);
    spark(p, white, 15, 1.9, id);
    tag([x, 0, 0], text, color, 'pole', id, null, null, 29);
  }
  if (d.open) {
    const x = [-4.89, -3.29, -1.56, 0, 1.54, 3.24, 4.86];
    const h = [1.61, 2.83, 3.0, 1.66, 2.72, 2.28, 1.61];
    const names = [
      ['Input'],
      ['Query', 'Key', 'Value'],
      Array.from({ length: 8 }, (_, i) => 'Head ' + (i + 1)),
      ['Residual sum'],
      ['Gate', 'Up'],
      ['SwiGLU'],
      ['Layer output'],
    ];
    for (let i = 0; i < 7; i++) {
      const color = C[i],
        parts = d.sections[i],
        gap = i === 2 ? 0.096 : 0.145;
      const total = parts.reduce((a, v) => a + v.length, 0);
      let y = h[i] / 2;
      for (let j = 0; j < parts.length; j++) {
        const height = ((h[i] - (parts.length - 1) * gap) * parts[j].length) / total;
        const yy = y - height / 2;
        const muted = i === 2 && d.off[j];
        const shade = muted ? '#50596b' : i === 1 ? [C[1], C[2], C[3]][j] : i === 4 ? C[4 + j] : color;
        const p = [x[i], yy, 0];
        pane(
          p,
          height,
          i === 2 ? 1.62 : 1.4,
          shade,
          i,
          parts[j],
          names[i][j],
          i === 2 ? (muted ? 'Muted · select to inspect' : 'Select to follow this head') : d.tips[i],
          i === 2 ? () => d.headPick(j) : () => d.pick(i),
          parts[j].length === 172 ? 16 : 8,
        );
        glow(p, shade, 0.72, height * 0.84, 0.21, i);
        if (i === 2) tag([x[i] - 0.12, yy, 0.91], 'H' + (j + 1), shade, 'head-number', i, 'choose-head', j);
        y -= height + gap;
      }
      const above = i > 3;
      labelStage(i, x[i], (above ? 1 : -1) * (h[i] / 2 + 0.15), above);
      if (i === 6) continue;
      for (let n = 0; n < 56; n++) {
        const t = n / 55 - 0.5;
        path(
          [x[i] + 0.06, t * h[i] * 0.94, rand() - 0.5],
          [x[i + 1] - 0.06, t * h[i + 1] * 0.94, rand() - 0.5],
          color,
          C[i + 1],
          0.61,
          0.25 + rand() * 0.44,
          i,
          0.52 * (rand() - 0.5),
        );
      }
    }
    for (let j = 0; j < 2; j++) {
      const sign = j === 0 ? 1 : -1,
        a = j * 3,
        b = a + 3;
      for (let k = 0; k < 8; k++) {
        const offset = (k - 3.5) * 0.023;
        const lift = sign * (2.39 + offset);
        wire(
          [x[a], sign * 0.79, offset],
          [x[a], lift, offset],
          [x[b], lift, offset],
          [x[b], sign * 0.79, offset],
          C[a],
          C[b],
          0.96,
          0.35,
          a,
          0.74,
        );
      }
      const p = [x[b], sign * 0.85, 0];
      ring(p, 0.12, C[b], 1, b, 1.2);
      spark(p, C[b], 14, 1, b);
      tag([x[a] / 2 + x[b] / 2, sign * 1.995, 0], 'Residual add', C[b], 'skip', b, null);
    }
    // Neighboring layers remain accessible at the sides of an open block.
    for (const dir of [-1, 1]) {
      const n = d.layer + 1 + dir;
      if (n < 1 || n > 5) continue;
      const x0 = dir * 5.63;
      for (let k = 0; k < 3; k++) frame([x0 + k * 0.068 * dir, 0, 0], [0.02, 1.14, 0.63], C[n], -1, 0.28);
      for (let k = -3; k <= 3; k++)
        path([x0, k * 0.14, 0], [dir * 4.86, k * 0.2, 0], C[n], C[n], 0.64, 0.4, -1);
      target(
        [x0, 0, 0],
        [0.19, 1.18, 0.68],
        -1,
        () => ['Open layer ' + n, '', 'Neighboring block'],
        () => d.neighbor(n),
      );
    }
    return;
  }
  if (d.lens === 'heads') {
    const selected = d.head,
      att = d.token.layers[d.layer].attention;
    const order = sorted(att[selected])
      .slice(0, 8)
      .sort((a, b) => a - b);
    const inputs = order.map((j, i) => [
      -4.03,
      1.71 - ((i + 0.5) * 3.42) / order.length,
      0.47 * Math.cos(i * 0.82),
    ]);
    const hue = (h) => blend(C[1], C[5], h / 7);
    inputs.forEach((p, i) => {
      const j = order[i],
        t = att[selected][j];
      box(p, [0.15, 0.17, 0.45], C[0], 0.64, -1, 2);
      spark(p, C[0], 14, 1);
      glow(p, C[0], 0.32, 0.18, 0.4);
      tag([p[0] - 0.35, p[1], p[2]], piece(s.tokens[j]) + '  ' + pct(t), C[0], 'input-node', -1, 'token', j);
    });
    for (let h = 0; h < 8; h++) {
      const active = selected === h,
        muted = d.off[h],
        color = muted ? '#748097' : hue(h);
      const y = (3.5 - h) * 0.477,
        x = -0.36 + 0.27 * Math.sin(h * 0.8),
        z = 0.57 * Math.cos(h * 0.8);
      const p = [x, y, z];
      inputs.forEach((a, i) => {
        const strength = att[h][order[i]];
        path(
          a,
          [x - 0.25, y, z],
          C[0],
          color,
          0.54 + strength * 3.9,
          active ? 0.68 + strength * 0.52 : 0.09 + strength * 0.34,
          h,
          (rand() - 0.5) * 0.51,
        );
      });
      const v = d.token.layers[d.layer].mix.subarray(8 * h, 8 * h + 8);
      tiles(p, 0.31, 1.3, v, color, h, 8, peak(v), 0.44);
      frame(p, [0.46, 0.31, 1.31], color, h, active ? 1 : 0.52);
      glow(p, color, 0.94, 0.36, active ? 0.47 : 0.14, h);
      tag(
        [x + 0.3, y, z - 0.72],
        'H' + (h + 1) + (muted ? ' ×' : ''),
        color,
        'head-tag',
        h,
        'choose-head',
        h,
      );
      target(
        p,
        [0.56, 0.37, 1.36],
        h,
        () => [
          'Head ' + (h + 1),
          muted ? 'Muted' : pct(Math.max(...att[h])),
          'Select to inspect its attention',
        ],
        () => d.headPick(h),
      );
      if (!muted)
        for (let j = 0; j < 8; j++)
          path(
            [x + 0.25, y, z + (j - 3.5) * 0.152],
            [3.27, (3.5 - h) * 0.25, (j - 3.5) * 0.142],
            color,
            C[6],
            active ? 1.25 : 0.73,
            active ? 0.85 : 0.24,
            h,
            (j - 3.5) * 0.048,
          );
    }
    pane(
      [3.34, 0, 0],
      2.04,
      1.25,
      C[6],
      9,
      d.token.layers[d.layer].mix,
      'Joined heads',
      'Open attention map',
      () => setView('attention'),
    );
    tag([3.34, -1.15, 0], '64 outputs', C[6], 'sheet-name below', 9, 'view', 'attention', 12);
    return;
  }
  // Every block contains the actual 64 residual coordinates, eight grouped
  // attention outputs and 172 gated features in three spatially distinct banks.
  for (let i = 0; i < 7; i++) {
    const col = C[i],
      x = xs[i],
      outer = i === 0 || i === 6;
    const height = outer ? 2.28 : 2.81;
    const width = outer ? 1.16 : 1.38;
    const body = [x + (outer ? 0 : 0.168), 0, 0];
    const max = peak(V[i]);
    for (let j = 0; j < 55; j++) {
      const q = [x + (rand() - 0.5) * 1.28, (rand() - 0.5) * height * 1.25, (rand() - 0.5) * 1.88];
      spark(q, col, 0.8 + rand() * 2.35, 0.18 + rand() * 0.52, i);
    }
    glow([x, 0, 0], col, 1.12, height * 0.82, 0.34, i);
    if (!outer) {
      const b = d.token.layers[i - 1];
      const mixMax = peak(b.mix);
      for (let h = 0; h < 8; h++) {
        const v = b.mix.subarray(h * 8, h * 8 + 8),
          p = [x - 0.168, (3.5 - h) * 0.343, 0];
        const tone = d.muted.has((i - 1) * 8 + h) ? '#576079' : blend(col, white, 0.055);
        tiles(p, 0.263, width + 0.06, v, tone, i, 8, mixMax, 0.14);
        frame(p, [0.16, 0.277, width + 0.064], tone, i, 0.38);
        box([x - 0.168, p[1], width * 0.5 + 0.052], [0.104, 0.125, 0.025], tone, 0.95, i, 2);
        spark([x - 0.168, p[1], width * 0.5 + 0.058], tone, 6, 0.77, i);
        for (let n = 0; n < 4; n++) {
          const z = (n - 1.5) * 0.37;
          path(
            [x - 0.16, p[1], z],
            [x + 0.16, p[1] + (rand() - 0.5) * 0.23, z],
            col,
            col,
            0.58,
            0.62,
            i,
            (rand() - 0.5) * 0.11,
          );
        }
      }
      const active = b.active,
        scale = peak(active);
      for (let n = 0; n < active.length; n++) {
        const mag = Math.sqrt(Math.abs(active[n]) / scale);
        const p = [x, (0.5 - Math.floor(n / 10) / 17) * 2.87, (4.5 - (n % 10)) * 0.15];
        spark(p, blend(col, white, mag * 0.4), 1.72 + mag * 3.6, 0.32 + mag, i);
      }
      for (let side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const z = (k - 1.5) * 0.35;
          wire(
            [x - 0.26, side * 1.28, z],
            [x - 0.33, side * 1.72, z],
            [x + 0.25, side * 1.72, z],
            [x + 0.24, side * 1.34, z],
            col,
            col,
            0.9,
            0.69,
            i,
          );
        }
      }
      target(
        [x - 0.19, 0, 0],
        [0.26, height, width + 0.06],
        i,
        (hit) => {
          const h = Math.min(7, Math.max(0, Math.floor(4 - hit.y / 0.343))),
            w = b.attention[h],
            j = w.indexOf(Math.max(...w));
          return [
            'Layer ' + i + ' · Head ' + (h + 1),
            pct(w[j]),
            'Top attention on “' + piece(s.tokens[j]) + '” · Click to open',
          ];
        },
        () => d.pick(i),
      );
    }
    pane(
      body,
      height,
      width,
      col,
      i,
      V[i],
      d.names[i],
      outer ? d.tips[i] : 'Click to unfold layer ' + i,
      () => d.pick(i),
    );
    // Etched position marks on the edge of each slab.
    for (let k = 0; k <= 64; k++) {
      const y = height * (k / 64 - 0.5),
        z = width * 0.5 + 0.01;
      line(
        [body[0] - 0.053, y, z],
        [body[0] + (k % 8 === 0 ? 0.061 : 0.007), y, z],
        col,
        k % 8 === 0 ? 0.95 : 0.52,
        col,
        i,
      );
    }
    labelStage(i, x, outer ? 1.31 : -1.73, outer);
    if (!outer) tag([x, 1.82, 0], d.probes[i], col, 'probe', i, 'trace', null, -6);
  }
  for (let j = 0; j < 2; j++) emitter(ends[j], C[j * 6], j * 6, d.ends[j], j ? 1 : -1);
  for (let i = 0; i < 8; i++) {
    const pole = i === 0 || i === 7,
      a = Math.max(0, i - 1),
      b = Math.min(6, i);
    const x1 = i === 0 ? ends[0] : xs[a] + (a === 0 || a === 6 ? 0.065 : 0.262);
    const x2 = i === 7 ? ends[1] : xs[b] - (b === 0 || b === 6 ? 0.091 : 0.294);
    for (let j = 0; j < (pole ? 144 : 96); j++) {
      const f = ((j % 8) - 3.5) / 3.5,
        z = ((Math.floor(j / 8) % 8) - 3.5) / 3.5;
      const start = i === 0 ? [x1, 0, 0] : [x1, f * (a === 0 || a === 6 ? 0.99 : 1.22), z * 0.59];
      const end =
        i === 7
          ? [x2, 0, 0]
          : [
              x2,
              (f * 0.64 + 0.36 * Math.sin(j * 3.45 + i)) * (b === 0 || b === 6 ? 1.02 : 1.26),
              0.6 * Math.cos(3.7 * j),
            ];
      const bend = (rand() - 0.5) * (pole ? 0.62 : 0.38);
      path(start, end, C[a], C[b], 0.53 + rand() * 0.65, 0.2 + rand() * 0.43, a, bend);
      if (j % 3 === 0) spark(end, C[b], 2.2 + rand() * 3.6, 0.77, b);
    }
  }
}

// Seven learned projections from the selected layer. Colors are signed,
// and a ray hit resolves to an actual weight in the original float32 array.
function weightLayout(d, g) {
  const { frame, glow, line, spark, target, tag } = g;
  const list = projections().slice(0, 7);
  const x = [-4.8, -3.3, -2.06, -0.68, 0.88, 2.38, 4.39];
  const names = ['Query', 'Key', 'Value', 'Out', 'Gate', 'Up', 'Down'];
  list.forEach(([key, name, weights, input], i) => {
    const cols = input.length,
      rows = weights.length / cols;
    const h = rows === 172 ? 3.28 : rows === 64 ? 1.94 : 1.1,
      w = cols === 172 ? 2.48 : 1.23;
    const color = d.colors[i],
      p = [x[i], 0, 0];
    frame(p, [0.062, h, w], color, i, 0.92);
    glow(p, color, 0.86, h * 0.85, 0.145);
    const cell = (q) => [
      Math.max(0, Math.min(rows - 1, Math.floor((0.5 - q.y / h) * rows))),
      Math.max(0, Math.min(cols - 1, Math.floor((0.5 - q.z / w) * cols))),
    ];
    target(
      p,
      [0, h, w],
      i,
      (q) => {
        const [r, c] = cell(q);
        return [
          names[i] + ' [' + r + ', ' + c + ']',
          fixed(weights[r * cols + c]),
          'Click to multiply row ' + r,
        ];
      },
      (q) => mathDialog(key, cell(q)[0]),
      { weights, rows, cols },
    );
    for (let j = 0; j <= 16; j++) {
      const yy = h * (0.5 - j / 16);
      line([x[i], yy, w * 0.5], [x[i] + 0.08, yy, w * 0.5], color, 0.91, color, i);
      if (j % 4 === 0) spark([x[i], yy, w * 0.5], color, 5, 0.78);
    }
    tag([x[i], -h * 0.5 - 0.17, 0], names[i], color, 'weight-tag', i, 'weight-row', key, 18);
    tag([x[i], h * 0.5 + 0.21, 0], rows + '×' + cols, color, 'weight-size', i, null, null, -10);
  });
}
function addWeightFaces(T, layout, u) {
  const textures = [];
  for (const { p, d, id, weights, rows, cols } of layout.targets) {
    const buf = new Uint8Array(weights.length * 4);
    const scale = 1 / Math.sqrt(weights.reduce((a, n) => a + n * n, 0) / weights.length);
    weights.forEach((value, i) => {
      const t = Math.min(1, Math.abs(value) * scale * 0.47);
      const ink = value >= 0 ? [67, 237, 193] : [175, 130, 255];
      for (let k = 0; k < 3; k++) buf[i * 4 + k] = ink[k] * (0.16 + 0.84 * t);
      buf[i * 4 + 3] = 255;
    });
    const tex = new T.DataTexture(buf, cols, rows, T.RGBAFormat, T.UnsignedByteType);
    tex.needsUpdate = true;
    textures.push(tex);
    const m = new T.ShaderMaterial({
      uniforms: { ...u, sheet: { value: tex }, num: { value: id } },
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      forceSinglePass: true,
      vertexShader:
        'varying vec2 st;void main(){st=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'uniform sampler2D sheet;uniform float hotId,num;varying vec2 st;void main(){vec3 rgb=texture2D(sheet,st).rgb;gl_FragColor=vec4(rgb*(hotId==num?1.2:1.),.94);}',
    });
    const mesh = new T.Mesh(new T.PlaneGeometry(d[2], d[1]), m);
    mesh.rotation.y = Math.PI / 2;
    mesh.position.set(...p);
    mesh.renderOrder = 1;
    layout.group.add(mesh);
  }
  layout.dispose = () => textures.forEach((t) => t.dispose());
}
