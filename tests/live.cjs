// Requires the running TokenScope host and the three local models. No fixtures
// or mocked responses: these checks exercise Ollama, Rust and the WebGL client.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
(async () => {
  const browser = await chromium.launch({
    args: process.env.ANGLE ? ['--use-angle=' + process.env.ANGLE] : [],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 240));
    });
    p.on('request', (r) => {
      if (!r.url().startsWith('http://127.0.0.1:4371/') && !r.url().startsWith('data:')) errors.push(r.url());
    });
    await p.goto('http://127.0.0.1:4371/#systems/agents');
    const click = (name) =>
      p
        .locator('[data-do="' + name + '"]')
        .first()
        .click();
    const topic = async (name) => {
      await p.locator('[data-do=live-topic][data-value="' + name + '"]').click();
    };
    const run = async (name) => {
      await p.waitForSelector('#live-run:enabled');
      await p.click('#live-run');
      await p.waitForFunction(
        () => runState().events.some((e) => e.event === 'delta' || e.event === 'error'),
        null,
        { timeout: 90000 },
      );
      const streamed = await p.evaluate(() => !!liveLab.abort);
      await p.waitForFunction(() => !liveLab.abort, null, { timeout: 120000 });
      const events = await p.evaluate(() => runState().events);
      const results = events.filter((e) => e.event === 'result');
      console.log(
        name,
        streamed ? 'streamed' : 'finished',
        events.length,
        results.map((r) => r.name),
        events.at(-1),
      );
      assert.equal(events.at(-1).event, 'done');
      assert.ok(events.some((e) => e.tokens?.some((t) => t.top.length > 1)));
      assert.ok(events.every((e, i) => !i || e.ms >= events[i - 1].ms));
      for (const r of results)
        assert.ok(events.some((e) => e.event === 'proposal' && e.name === r.name && e.turn === r.turn));
      assert.equal(await p.locator('#trace-world canvas').count(), 1);
      assert.ok((await p.locator('.trace-tag').count()) >= 3);
      if (name === 'agents' || name === 'coding') assert.ok(streamed);
      return { results, events };
    };
    const { results } = await run('agents');
    assert.deepEqual(
      results.map((e) => e.name),
      ['stock', 'restock', 'pack', 'inspect_parcel'],
    );
    assert.equal(results.at(-1).result.in_parcel, 4);
    await p.locator('[data-do=trace-view][data-value=tokens]').click();
    await p.waitForSelector('.trace-tag.right');
    await click('live-prev');
    const pos = await p.evaluate(() => runState().pos);
    await click('live-prev');
    assert.equal(await p.evaluate(() => runState().pos), pos - 1);
    await click('live-end');
    await click('live-replay');
    await p.waitForTimeout(450);
    assert.ok(await p.evaluate(() => !!liveLab.replay && runState().pos < runState().events.length - 1));
    await click('live-replay');
    await click('live-end');
    const dl = p.waitForEvent('download');
    await click('live-save');
    const path = await (await dl).path();
    const trace = JSON.parse(await fs.readFile(path, 'utf8'));
    assert.equal(trace.events.at(-1).event, 'done');
    await p.fill('#live-stock', '8');
    const stocked = await run('stocked agent');
    assert.equal(stocked.results[0].result.available, 8);
    assert.ok(!stocked.results.some((r) => r.name === 'restock'));
    await p.fill('#live-budget', '1');
    assert.equal((await run('limited agent')).results.length, 1);
    await topic('coding');
    const coded = await run('coding');
    assert.equal(coded.results[0].result.total, 5);
    assert.ok((await p.locator('.test-line').count()) >= 5);
    await topic('reasoning');
    const checked = await run('reasoning');
    assert.ok(checked.events.some((e) => e.event === 'review'));
    assert.ok(checked.results.some((t) => t.name === 'calculate'));
    await topic('tools');
    await p.fill('#live-query', 'Use the quote tool to quote 9 items at 208 cents each. Give the total.');
    assert.equal((await run('tools')).results[0].result.total_cents, 1872);
    await topic('training');
    assert.ok((await run('training')).results[0].result.final_loss < 0.01);
    await topic('robotics');
    assert.equal((await run('robotics')).results[0].result.reachable, true);
    await topic('retrieval');
    assert.equal((await run('retrieval')).results[0].result.matches[0].id, 'D1');
    await topic('vision');
    await p.setInputFiles('#live-image', 'robotics.png');
    const vision = await run('vision');
    assert.match(vision.events[0].model, /llava/);
    assert.ok(!JSON.stringify(vision).includes('image/jpeg;base64'));
    await topic('coding');
    await p.click('#live-run');
    await p.waitForFunction(() => runState().events.some((e) => e.event === 'turn'));
    await p.click('#live-run');
    assert.equal(await p.evaluate(() => runState().events.at(-1).event), 'cancelled');
    for (const w of [1440, 1120, 960, 768, 390, 320]) {
      await p.setViewportSize({ width: w, height: 800 });
      await topic('agents');
      await p.waitForTimeout(90);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), w, 'overflow at ' + w);
    }
    await p.click('nav [data-value=model]');
    assert.equal(await p.locator('.model-btn span').textContent(), 'TinyStories 260K');
    assert.deepEqual(errors, []);
    console.log('OK real streaming, intervention, replay, export, cancel, tools, image, widths');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
