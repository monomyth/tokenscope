// Run against the local host, with native generation enabled. No recorded data.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
(async () => {
  const browser = await chromium.launch({
    args: process.env.ANGLE ? ['--use-angle=' + process.env.ANGLE] : [],
  });
  try {
    const errors = [];
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 250));
    });
    p.setDefaultTimeout(10000);
    await p.goto('http://127.0.0.1:4371/#systems/agents');
    const click = (a, v) =>
      p
        .locator('[data-do="' + a + '"]' + (v == null ? '' : '[data-value="' + v + '"]'))
        .first()
        .click();
    await click('trace-view', 'granite');
    await p.evaluate(() => {
      window.captures = [];
      const original = granite.world.update;
      granite.world.update = (...args) => {
        if (args[1] && liveLab.abort) window.captures.push(granite.sample.key);
        return original(...args);
      };
    });
    await click('live-run');
    await p.waitForFunction(() => captures.length >= 2 || runState().events.at(-1)?.event === 'error', null, {
      timeout: 90000,
    });
    assert.ok(await p.evaluate(() => !!liveLab.abort));
    await click('g-open');
    await click('g-head', 7);
    await p.waitForFunction(() => !liveLab.abort, null, { timeout: 90000 });
    await p.waitForFunction(() => !!granite.raw);
    const run = await p.evaluate(() => {
      const r = runState(),
        steps = r.events.filter((e) => e.event === 'delta'),
        contexts = r.events.filter((e) => e.event === 'context');
      for (const c of contexts) {
        const seen = c.ids.slice();
        for (const e of steps.filter((o) => o.turn === c.turn)) {
          const f = e.tokens[0].frame;
          if (
            f.position !== seen.length - 1 ||
            f.input !== seen.at(-1) ||
            f.addError > 0.004 ||
            f.rowError > 0.004 ||
            atob(f.bins).length !== 30240
          )
            throw Error('Token alignment or summary failed');
          seen.push(f.id);
        }
      }
      return {
        calls: contexts.length,
        tokens: steps.length,
        draws: new Set(captures).size,
        engine: r.events[0].engine,
        complete: r.events.at(-1).reason,
      };
    });
    console.log('Decode stream', run);
    assert.equal(run.complete, 'stop');
    assert.equal(run.engine, 'llama.cpp · Metal');
    assert.ok(run.calls >= 3 && run.draws === run.tokens);
    assert.ok((await p.locator('.solo-source:visible').count()) > 0);
    await p.keyboard.press('Escape');
    assert.ok(await p.evaluate(() => granite.deep && !granite.solo));
    await p.keyboard.press('Escape');
    assert.ok(await p.evaluate(() => !granite.deep));
    await click('trace-view', 'route');
    await p.locator('.trace-tag.top').first().click();
    await p.waitForFunction(() => granite.sample?.turn === 1 && granite.raw);
    const verify = async (layer, turn) => {
      await p.selectOption('#g-layer', String(layer));
      await p.waitForFunction(
        ([l, t]) => granite.layer === l && granite.sample?.turn === t && !!granite.raw,
        [layer, turn],
      );
      const stats = await p.evaluate(() => {
        const { sample, raw, layer } = granite;
        const row = sample.data[layer],
          n = sample.position + 1;
        const rms = (v) => Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length);
        let worst = 0;
        for (let i = 0; i < 40; i++) {
          const a = raw.weights.subarray(n * i, n * (i + 1));
          const sum = a.reduce((v, x) => v + x, 0);
          if (
            Math.abs(sum - 1) > 0.002 ||
            Math.abs(Math.max(...a) - row.peak[i]) > 0.001 ||
            Math.abs(a[row.key[i]] - row.peak[i]) > 0.001
          )
            throw Error('Incorrect head weight');
          const head = raw.heads.subarray(64 * i, 64 * i + 64);
          worst = Math.max(worst, Math.abs(rms(head) - row.energy[i]) / Math.max(0.0001, row.energy[i]));
        }
        for (let j = 0; j < 128; j++) {
          const v = rms(raw.res.subarray(j * 20, j * 20 + 20)),
            ff = rms(raw.ff.subarray(j * 64, j * 64 + 64));
          worst = Math.max(
            worst,
            Math.abs(v - row.bins[j]) / Math.max(0.0001, v),
            Math.abs(ff - row.ffBins[j]) / Math.max(0.0001, ff),
          );
        }
        return {
          worst,
          n,
          turn: sample.turn,
          ff: raw.ff.length,
          heads: raw.heads.length,
          res: raw.res.length,
        };
      });
      assert.equal(stats.ff, 8192);
      assert.equal(stats.res, 2560);
      assert.equal(stats.heads, 2560);
      assert.ok(stats.worst < 0.002);
      console.log('OK', layer + 1, stats.turn, stats.n, stats.worst);
    };
    for (let t = 1; t <= run.calls; t++) {
      await p.selectOption('#g-call', String(t));
      await verify(((t - 1) * 7) % 40, t);
    }
    await verify(39, run.calls);
    await click('g-type', 'ff');
    const pending = p.waitForEvent('download');
    await click('g-export');
    const download = await pending;
    const rows = (await fs.readFile(await download.path(), 'utf8')).split('\n');
    const n = await p.evaluate(() => granite.sample.position + 1);
    assert.equal(rows.length, 1 + 13312 + 40 * n);
    await click('live-prev');
    await p.waitForFunction((old) => granite.sample.position + 1 < old && !!granite.raw, n);
    await click('trace-view', 'route');
    await click('live-end');
    await p.waitForTimeout(240);
    const label = await p.locator('.trace-tag.top').first().boundingBox();
    await p.mouse.move(label.x + label.width / 2, label.y + label.height + 64);
    await p.mouse.wheel(0, -205);
    await p.waitForFunction(() => liveLab.lens === 'granite' && granite.sample?.turn === 1);
    await p.locator('.g-mark.depth').first().click();
    await click('g-head', 39);
    for (const width of [1280, 1024, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 820 });
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.deepEqual(errors, []);
    console.log('OK call and token navigation, layer integrity, CSV, wheel, mobile');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
