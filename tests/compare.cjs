// Exercises real Granite twice per pair. Requires the running local host.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
(async () => {
  const browser = await chromium.launch({
    args: process.env.ANGLE ? ['--use-angle=' + process.env.ANGLE] : [],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 300));
    });
    p.on('request', (r) => {
      if (!r.url().startsWith('http://127.0.0.1:4371/') && !r.url().startsWith('data:')) errors.push(r.url());
    });
    p.setDefaultTimeout(10000);
    const btn = (a, i) =>
      p.locator('[data-do="' + a + '"]' + (i == null ? '' : '[data-value="' + i + '"]')).first();
    const click = (a, i) => btn(a, i).click();
    const waitData = () => p.waitForFunction(() => compareUI?.raw?.every((v) => v));
    async function run() {
      await p.click('#live-run');
      await p.waitForFunction(() => liveLab.abort);
      await p.waitForFunction(() => !liveLab.abort, null, { timeout: 170000 });
      const pair = await p.evaluate(() =>
        pairState().records.map((r) => ({
          done: r.frame.done,
          error: r.frame.error,
          turns: r.frame.turns.length,
          tools: r.calls.map((c) => c.name),
          inventory: r.frame.inventory,
          answer: r.answer,
          edits: r.frame.started?.edits,
        })),
      );
      console.log(pair);
      assert.ok(pair.every((r) => r.done === 'Run ended'));
      assert.deepEqual(pair[0].edits, []);
      const check = await p.evaluate(() => {
        const [a, b] = pairState().records;
        return (
          JSON.stringify(a.frame.turns[0].context.ids) === JSON.stringify(b.frame.turns[0].context.ids) &&
          [a, b].every((r) =>
            r.frame.turns.every(
              (t) => JSON.stringify(t.context.edits) === JSON.stringify(r.frame.started.edits),
            ),
          )
        );
      });
      assert.ok(check);
      await waitData();
      return pair;
    }
    await p.goto('http://127.0.0.1:4371/#systems/agents/compare');
    const pair = await run();
    assert.equal(pair[0].inventory.inspected, true);
    assert.equal(pair[1].inventory.inspected, false);
    assert.equal(pair[1].edits[0].layer, 30);
    assert.equal(await p.locator('.duo-scene canvas').count(), 2);
    assert.ok((await p.locator('.side-1 .absent').count()) >= 1);
    await click('pair-details', 1);
    await p.keyboard.press('Escape');
    await click('pair-split');
    await p.waitForFunction(() => pairState().mode === 'layers');
    assert.match(await p.locator('#pair-note').innerText(), /Same prefix/);
    assert.ok(
      await p.evaluate(
        () => compareUI.raw[1].heads.every((x) => x === 0) && compareUI.raw[1].ff.every((x) => x === 0),
      ),
    );
    await click('pair-step', 1);
    await waitData();
    assert.match(await p.locator('#pair-note').innerText(), /Different prefixes/);
    await click('pair-bar', 30);
    await p.waitForTimeout(500);
    const box = await p.locator('.duo-scene canvas').first().boundingBox();
    const before = await p.evaluate(() => compareUI.worlds[1].pose().angle);
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width / 2 - 38, box.y + box.height / 2 + 10, { steps: 5 });
    await p.mouse.up();
    await p.waitForTimeout(80);
    const poses = await p.evaluate(() => compareUI.worlds.map((w) => w.pose()));
    assert.deepEqual(poses[0], poses[1]);
    assert.ok(Math.abs(poses[0].angle - before) > 0.1);
    await click('live-fit');
    await click('pair-mode', 'head');
    await click('pair-mode', 'unit');
    await click('pair-play');
    await p.waitForTimeout(460);
    await click('pair-play');
    await click('pair-shift');
    await waitData();
    assert.match(await p.locator('#pair-note').innerText(), /P\(chosen token\)/);
    await click('pair-clear');
    await click('pair-head', 3);
    await p.fill('#pair-unit', '1286');
    await click('pair-unit-toggle');
    assert.match(await p.locator('#edit-notice').innerText(), /pending/);
    const modified = await run();
    assert.deepEqual(modified[1].edits, [
      { kind: 'head', layer: 30, index: 3 },
      { kind: 'neuron', layer: 30, index: 1286 },
    ]);
    assert.ok(
      await p.evaluate(
        () =>
          compareUI.raw[1].heads.slice(192, 256).every((x) => x === 0) &&
          compareUI.raw[1].ff[1286] === 0 &&
          compareUI.raw[0].heads.slice(192, 256).some((x) => x !== 0),
      ),
    );
    const pending = p.waitForEvent('download');
    await click('live-save');
    const trace = JSON.parse(await fs.readFile(await (await pending).path(), 'utf8'));
    assert.equal(trace.spec.edits.length, 2);
    assert.ok(trace.edited.length > 2 && trace.baseline.length > 2);
    await click('pair-clear');
    await click('pair-mode', 'route');
    const control = await run();
    assert.deepEqual(control[0], control[1]);
    assert.ok(await p.evaluate(() => firstDifference(pairState().records).token === null));
    for (const w of [1280, 980, 768, 390, 320]) {
      await p.setViewportSize({ width: w, height: 800 });
      for (const mode of ['route', 'layers', 'unit']) {
        await click('pair-mode', mode);
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth),
          w,
          'overflow ' + w + ' ' + mode,
        );
      }
    }
    await p.setViewportSize({ width: 1440, height: 900 });
    await click('pair-example', 26);
    await p.click('#live-run');
    await p.waitForFunction(() => liveLab.abort);
    await p.click('#live-run');
    assert.equal(await p.evaluate(() => liveLab.abort), null);
    await p.locator('.pair-back').click();
    await p.waitForFunction(() => !compareUI && !document.body.classList.contains('in-compare'));
    assert.equal(await p.locator('#live-run').innerText(), 'Run');
    await click('trace-view', 'compare');
    await p.locator('.pair-back').click();
    assert.equal(await p.locator('#duo').count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      'OK independent paired inference, host decisions, head + neuron composition, control, linked cameras, replay, export, widths, cancellation',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
