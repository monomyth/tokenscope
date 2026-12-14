// Run against any saved TokenScope HTML file, with networking disabled.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { pathToFileURL } = require('node:url');
const file = process.argv[2] || 'index.html';
(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: process.env.ANGLE ? ['--use-angle=' + process.env.ANGLE] : [],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true });
    p.on('pageerror', (e) => console.log(e));
    await p.goto(pathToFileURL(file).href);
    await p.waitForSelector('.sheet-name');
    const stats = await p.evaluate(async () => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const renderer = gl?.getParameter(
        gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL,
      );
      const sample = async (cb, n) => {
        const arr = [];
        for (let i = 0; i < n + 2; i++) {
          const start = performance.now();
          await cb(i);
          if (i > 1) arr.push(performance.now() - start);
        }
        return +arr.sort((a, b) => a - b)[n >> 1].toFixed(2);
      };
      const next = () => new Promise(requestAnimationFrame);
      const ids = model
        .encode('Once upon a time, there was a little girl named Lily. '.repeat(10))
        .slice(0, 128);
      const t128 = await sample(() => model.run(ids), 7);
      const base = model.run(ids.slice(0, 32));
      const sweep32 = await sample(() => {
        for (let h = 0; h < 40; h++) {
          if (model.scanHead) model.scanHead(base, h);
          else model.run(ids.slice(0, 32), new Set([h]), base);
        }
      }, 3);
      const stages = await sample((i) => chooseStage(i % 7), 41);
      chooseStage(0);
      const c = document.querySelector('#world');
      const event = (name, i) =>
        c.dispatchEvent(
          new PointerEvent(name, {
            pointerId: 1,
            clientX: 440 + 80 * Math.sin(i * 0.057),
            clientY: 330 + 30 * Math.cos(i * 0.057),
            buttons: 1,
          }),
        );
      c.setPointerCapture = () => {};
      c.onpointerdown({ pointerId: 1, clientX: 440, clientY: 330, button: 0 });
      for (let i = 0; i < 14; i++) {
        event('pointermove', i);
        await next();
      }
      const times = [],
        start = performance.now();
      let last = start;
      for (let i = 14; i < 104; i++) {
        event('pointermove', i);
        await next();
        let t = performance.now();
        times.push(t - last);
        last = t;
      }
      event('pointerup', 104);
      const elapsed = performance.now() - start;
      return {
        renderer,
        version: typeof THREE === 'undefined' ? 'canvas' : THREE.REVISION,
        forward128ms: t128,
        sweep32ms: sweep32,
        stageCPUms: stages,
        orbitFPS: +(90000 / elapsed).toFixed(1),
        frameP95ms: +times.sort((a, b) => a - b)[85].toFixed(1),
      };
    });
    console.log(file, stats);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
