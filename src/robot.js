// Two links in the shoulder plane, rotated about a vertical base axis.
function armIK(p, [a, b], base, tool) {
  const radius = Math.hypot(p[0], p[2]),
    h = p[1] + tool - base;
  const d = Math.hypot(radius, h);
  if (d > a + b + 1e-6 || d < Math.abs(a - b) - 1e-6) return null;
  const phi =
    Math.atan2(h, radius) + Math.acos(Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))));
  const yaw = Math.atan2(p[0], p[2]);
  const elbow = [
    Math.sin(yaw) * a * Math.cos(phi),
    base + a * Math.sin(phi),
    Math.cos(yaw) * a * Math.cos(phi),
  ];
  return { elbow, yaw, base: [0, base, 0], wrist: [p[0], p[1] + tool, p[2]] };
}
function robotScene(canvas) {
  const T = THREE,
    gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
  if (!gl) return null;
  const renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(33, 1, 0.03, 55);
  const V = (...xyz) => new T.Vector3(...xyz);
  const mat = (color, metalness = 0.18, roughness = 0.32) =>
    new T.MeshStandardMaterial({ color, metalness, roughness });
  const snow = mat(0xb2c7dc, 0.43),
    white = mat(0xd2deec, 0.2),
    carbon = mat(0x172231, 0.58),
    graphite = mat(0x354662, 0.48),
    amber = mat(0xffa335, 0.1);
  const neon = new T.MeshBasicMaterial({ color: 0x62f4ce });
  const shadow = new T.MeshBasicMaterial({
    color: 0x010509,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  function mesh(parent, geometry, material, pos) {
    const m = new T.Mesh(geometry, material);
    m.position.set(...pos);
    parent.add(m);
    return m;
  }
  const box = (p, d, m, pos) => mesh(p, new T.BoxGeometry(...d), m, pos);
  const cyl = (p, r, h, m, pos, r2 = r) => mesh(p, new T.CylinderGeometry(r, r2, h, 48), m, pos);
  const circle = (p, r, m, pos) => {
    const el = mesh(p, new T.CircleGeometry(r, 48), m, pos);
    el.rotation.x = -Math.PI / 2;
    return el;
  };
  const addGroup = (parent = scene) => {
    const g = new T.Group();
    parent.add(g);
    return g;
  };
  const ring = (parent, r, t, material, position) => {
    const m = mesh(parent, new T.TorusGeometry(r, t, 8, 72), material, position);
    m.rotation.x = Math.PI / 2;
    return m;
  };
  scene.add(new T.HemisphereLight(0xd3eeff, 0x7385ac, 1.6));
  for (const [tone, strength, dir] of [
    [0xf4faff, 2.6, [3, 6, 4]],
    [0x5dfcda, 2.8, [-4, 3, -4]],
    [0xab8fff, 2.4, [5, 1, -4]],
  ]) {
    const sun = new T.DirectionalLight(tone, strength);
    sun.position.set(...dir);
    scene.add(sun);
  }
  box(scene, [7.9, 0.105, 4.12], mat(0x101d2b, 0.08, 0.79), [0.45, -0.06, 0.29]);
  const grid = new T.GridHelper(8, 24, 0x47778a, 0x324054);
  grid.scale.set(0.98, 1, 0.505);
  grid.position.set(0.45, 0, 0.29);
  scene.add(grid);
  for (const i of [-1, 1]) {
    box(scene, [7.86, 0.048, 0.069], graphite, [0.45, 0, 0.29 + i * 2.05]);
    for (let j = 0; j < 5; j++)
      box(scene, [0.53, 0.018, 0.027], neon, [-2.65 + 1.54 * j, 0.028, 0.29 + i * 2.05]);
  }
  circle(scene, 0.68, shadow, [0, 0.01, 0]);
  cyl(scene, 0.43, 0.14, graphite, [0, 0.08, 0], 0.5);
  cyl(scene, 0.381, 0.04, neon, [0, 0.158, 0]);
  cyl(scene, 0.26, 0.28, snow, [0, 0.302, 0], 0.393);
  cyl(scene, 0.29, 0.12, carbon, [0, 0.46, 0]);
  const target = addGroup();
  ring(target, 0.38, 0.017, neon, [0, 0.019, 0]);
  ring(target, 0.32, 0.007, neon, [0, 0.019, 0]);
  for (let i = 0; i < 4; i++) {
    const ang = i * Math.PI * 0.5;
    box(target, [0.13, 0.01, 0.018], neon, [Math.cos(ang) * 0.41, 0.025, Math.sin(ang) * 0.41]).rotation.y =
      ang;
  }
  const payload = addGroup(),
    shade = circle(scene, 0.29, shadow, [0, 0.02, 0]);
  box(payload, [0.46, 0.5, 0.46], amber, [0, 0, 0]);
  box(payload, [0.478, 0.072, 0.478], carbon, [0, 0.065, 0]);
  box(payload, [0.21, 0.023, 0.12], white, [0, 0.25, 0]);
  const links = [1.3, 1.2].map((length, i) => {
    const group = addGroup(),
      r = i ? 0.116 : 0.148;
    cyl(group, r * 0.91, length - 0.11, white, [0, length * 0.5, 0], r * 1.24);
    for (const side of [-1, 1]) {
      box(group, [0.06, length - 0.31, 0.086], graphite, [side * r, length * 0.5, 0]);
      box(group, [0.022, length * 0.48, 0.029], neon, [side * (r + 0.032), length * 0.5, 0]);
    }
    for (const f of [0.16, 0.82]) cyl(group, r * (f < 0.5 ? 1.24 : 1.04), 0.072, carbon, [0, length * f, 0]);
    return group;
  });
  const joints = [0.252, 0.211, 0.145].map((r) => {
    const joint = addGroup();
    cyl(joint, r, r * 1.94, graphite, [0, 0, 0]);
    for (const side of [-1, 1]) {
      cyl(joint, r * 0.91, 0.065, snow, [0, side * r, 0]);
      cyl(joint, r * 0.67, 0.08, carbon, [0, side * (r + 0.014), 0]);
      ring(joint, r * 0.49, 0.014, neon, [0, side * (r + 0.062), 0]);
      cyl(joint, r * 0.23, 0.04, graphite, [0, side * (r + 0.068), 0]);
    }
    return joint;
  });
  const gripper = addGroup();
  cyl(gripper, 0.105, 0.11, carbon, [0, 0.31, 0]);
  box(gripper, [0.82, 0.12, 0.22], snow, [0, 0.256, 0]);
  box(gripper, [0.7, 0.032, 0.023], carbon, [0, 0.255, 0.117]);
  const claws = [-1, 1].map((i) => {
    const claw = addGroup(gripper);
    box(claw, [0.066, 0.36, 0.15], graphite, [0, 0.075, 0]);
    box(claw, [0.047, 0.17, 0.18], carbon, [-i * 0.034, -0.037, 0]);
    box(claw, [0.019, 0.09, 0.153], neon, [i * 0.039, 0.068, 0]);
    return claw;
  });
  let spin = 0.3,
    tilt = 0.47,
    zoom = 1,
    previous = null,
    raf = 0,
    nowPose = null;
  const up = V(0, 1, 0),
    reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function draw() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    const far = Math.max(6.5, 10 / (width / height)) / zoom;
    const look = V(0.32, 1.04, 0.32);
    camera.position
      .copy(look)
      .add(
        V(Math.sin(spin) * Math.cos(tilt), Math.sin(tilt), Math.cos(spin) * Math.cos(tilt)).multiplyScalar(
          far,
        ),
      );
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    camera.lookAt(look);
    renderer.render(scene, camera);
  }
  function pose(d) {
    const ik = armIK(d.p, d.parts, d.base, d.tool);
    if (!ik) return;
    nowPose = d;
    const positions = [ik.base, ik.elbow, ik.wrist].map((v) => V(...v));
    links.forEach((link, i) => {
      const v = positions[i + 1].clone().sub(positions[i]).normalize();
      link.position.copy(positions[i]);
      link.quaternion.setFromUnitVectors(up, v);
    });
    joints.forEach((m, i) => {
      m.position.copy(positions[i]);
      m.quaternion.setFromUnitVectors(up, V(Math.cos(ik.yaw), 0, -Math.sin(ik.yaw)));
    });
    gripper.position.set(...d.p);
    claws.forEach((m, i) => (m.position.x = (i ? 1 : -1) * (0.39 - 0.102 * d.closed)));
    payload.position.set(...d.cube);
    shade.position.set(d.cube[0], 0.015, d.cube[2]);
    target.position.set(d.to[0], 0, d.to[2]);
    draw();
  }
  function change(d, smooth = true) {
    cancelAnimationFrame(raf);
    const a = nowPose;
    if (!a || !smooth || reduced.matches) {
      pose({ ...d, closed: +d.grip });
      return;
    }
    const begin = performance.now();
    function tick(t) {
      const f = Math.min(1, Math.max(0, (t - begin) / 740)),
        w = f * f * (3 - 2 * f);
      const tween = (p, q) => p.map((v, i) => v + (q[i] - v) * w);
      const closing = d.grip ? Math.max(0, w * 5 - 4) : Math.min(1, w * 5);
      pose({
        ...d,
        p: tween(a.p, d.p),
        cube: tween(a.cube, d.cube),
        closed: a.closed + (+d.grip - a.closed) * closing,
      });
      if (f < 1) raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
  }
  const obs = new ResizeObserver(() => {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    draw();
  });
  obs.observe(canvas);
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    previous = [e.clientX, e.clientY];
  };
  canvas.onpointermove = (e) => {
    if (!previous) return;
    spin -= (e.clientX - previous[0]) * 0.008;
    tilt = Math.min(1.42, Math.max(0.08, tilt + (e.clientY - previous[1]) * 0.007));
    previous = [e.clientX, e.clientY];
    draw();
  };
  canvas.onpointerup = canvas.onpointercancel = () => (previous = null);
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom = Math.max(0.62, Math.min(2.4, zoom * Math.exp(-e.deltaY * 0.0017)));
    draw();
  };
  return {
    change,
    reset() {
      spin = 0.3;
      tilt = 0.47;
      zoom = 1;
      draw();
    },
    dispose() {
      obs.disconnect();
      cancelAnimationFrame(raf);
      scene.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      renderer.dispose();
    },
  };
}
if (typeof module !== 'undefined') module.exports = armIK;
