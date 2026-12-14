// Optional integration test for the static deployment. Set GRANITE_GGUF
// to a compatible local file, or explicitly opt into the 2.1 GB network test.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const base = process.env.PAGES_URL || 'http://127.0.0.1:4781/tokenscope/';
(async () => {
  const browser = await chromium.launch({
    args: process.env.ANGLE ? ['--use-angle=' + process.env.ANGLE] : [],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const issues = [];
    p.on('pageerror', (e) => issues.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') issues.push(m.text().slice(0, 250));
    });
    p.on('request', (req) => {
      if (req.method() !== 'GET' || req.url().includes('/api/'))
        issues.push('Unexpected ' + req.method() + ' ' + req.url().slice(0, 72));
    });
    const button = (a, v) =>
      p.locator('[data-do="' + a + '"]' + (v == null ? '' : '[data-value="' + v + '"]')).first();
    const click = (a, v) => button(a, v).click();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForSelector('.sheet-name', { timeout: 10000 });
    assert.equal(await p.locator('.rankings span').first().innerText(), 'mom');
    await click('view', 'lessons');
    await click('topic', 'robotics');
    await click('view', 'systems');
    await click('live-topic', 'agents');
    await click('trace-view', 'compare');
    await p.waitForFunction(() => browserLab.status === 'available');
    assert.equal(await p.locator('#live-run').innerText(), 'Load Granite');
    await p.click('#live-run');
    assert.ok(await button('web-download').isVisible());
    assert.equal(await p.evaluate(() => browserLab.status), 'available');
    if (!process.env.GRANITE_GGUF && !process.env.TEST_DOWNLOAD) {
      assert.deepEqual(issues, []);
      console.log('Static shell, modes and opt-in verified');
      return;
    }
    if (process.env.TEST_DOWNLOAD) await click('web-download');
    else await p.setInputFiles('#web-file', process.env.GRANITE_GGUF);
    let progress = -1;
    for (let i = 0; i < 720; i++) {
      await p.waitForTimeout(1000);
      const snap = await p.evaluate(() => ({
        stage: browserLab.status,
        bytes: browserLab.bytes,
        error: browserLab.error,
        busy: !!liveLab.abort,
      }));
      if (snap.error) throw Error(snap.error);
      const percent = Math.floor((snap.bytes / 2099501664) * 10);
      if (progress !== percent) {
        console.log(snap.stage, Math.round(snap.bytes / 1e6) + ' MB');
        progress = percent;
      }
      if (snap.stage === 'ready' && !snap.busy) break;
    }
    await p.waitForFunction(() => compareUI?.raw.every((v) => !!v), null, { timeout: 20000 });
    const data = await p.evaluate(() =>
      pairState().records.map((r) => ({
        engine: r.frame.started?.engine,
        answer: r.answer,
        actions: r.calls.map((c) => c.name),
        inventory: r.frame.inventory,
        tokens: r.frame.history.length,
        done: r.frame.done,
      })),
    );
    console.log('Pair', JSON.stringify(data));
    assert.ok(data.every((d) => d.done === 'Run ended' && d.tokens > 0));
    assert.equal(data[0].inventory.inspected, true);
    assert.equal(data[1].inventory.inspected, false);
    await click('pair-split');
    await p.waitForFunction(() => pairState().mode === 'layers');
    assert.equal(
      await p.evaluate(
        () => compareUI.raw[1].heads.every((x) => x === 0) && compareUI.raw[1].ff.every((x) => x === 0),
      ),
      true,
    );
    await click('pair-bar', 30);
    await click('pair-mode', 'head');
    await click('pair-mode', 'unit');
    await p.locator('.pair-back').click();
    await click('trace-view', 'granite');
    await p.click('#live-run');
    await p.waitForFunction(() => granite.raw && !!liveLab.abort, null, { timeout: 60000 });
    await p.waitForFunction(() => !liveLab.abort && granite.raw, null, { timeout: 120000 });
    await click('g-open');
    await click('g-head', 12);
    assert.ok(
      await p.evaluate(
        () => granite.solo && granite.raw.weights.length === 40 * (granite.sample.position + 1),
      ),
    );
    const error = await p.evaluate(() =>
      Math.max(
        ...runState()
          .events.filter((e) => e.event === 'delta')
          .map((e) => e.tokens[0].frame.rowError),
      ),
    );
    assert.ok(error < 0.004);
    console.log('Layer rows checked · worst sum error', error);
    if (process.env.TEST_DOWNLOAD) {
      await p.reload();
      await p.waitForFunction(() => browserLab.status === 'available');
      console.log('Cached chunks', await p.evaluate(() => browserLab.available));
    }
    assert.deepEqual(issues, []);
    console.log('OK browser-only paired and single Granite inference');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
