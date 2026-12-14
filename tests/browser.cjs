// Optional browser checks. Use a local Playwright installation with Chromium.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs/promises');
(async () => {
  const browser = await chromium.launch({
    args: process.env.ANGLE ? ['--use-angle=' + process.env.ANGLE] : [],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, offline: true });
    page.setDefaultTimeout(4500);
    const issues = [];
    page.on('pageerror', (e) => issues.push(e));
    page.on('request', (req) => {
      if (req.url().startsWith('http')) issues.push(req.url());
    });
    const find = (action, value) =>
      page.locator(
        '[data-do="' + action + '"]' + (value === undefined ? '' : '[data-value="' + value + '"]'),
      );
    const click = (a, v) => find(a, v).first().click();
    const content = async (css) => (await page.locator(css).first().innerText()).trim();
    const press = (key) => page.keyboard.press(key);
    const view = (name) => page.locator('nav [data-value="' + name + '"]').click();
    await page.goto(pathToFileURL(path.join(__dirname, '../index.html')).href);
    await page.locator('.sheet-name').first().waitFor();
    assert.equal(await page.locator('.sheet-name').count(), 7);
    assert.equal(await content('.token-main strong'), 'her');
    assert.equal(await content('.rankings span:nth-child(3)'), '38.6%');
    await click('trace');
    assert.equal(await content('[data-do=jump][data-value="4"] .rank'), '#6');
    assert.equal(await content('[data-do=jump][data-value="5"] .rank'), '#1');
    await page.selectOption('#candidate', '374');
    assert.equal(await content('[data-do=jump][data-value="5"] .rank'), '#2');
    await click('jump', 3);
    await click('unfold');
    await click('stage', 5);
    assert.equal(await page.locator('.vector i').count(), 172);
    await click('values');
    await click('coord', 163);
    assert.equal(await content('.vector-detail h3'), 'Coordinate 163');
    const pending = page.waitForEvent('download');
    await click('csv');
    const download = await pending;
    const csv = await fs.readFile(await download.path(), 'utf8');
    assert.equal(csv.split('\n').length, 173);
    await page.locator('dialog [data-do=math]').click();
    await page.selectOption('#projection', 'read');
    await page.selectOption('#matrix-row', '357');
    assert.equal(await page.locator('.product tbody tr').count(), 64);
    assert.ok(Math.abs(Number(await content('.sum code')) - 14.65504) < 0.0001);
    await press('Escape');
    await press('Escape');
    assert.equal(await content('.timeline .at span'), 'Layer 3');
    await page.locator('.sheet-name[data-value="1"]').click();
    assert.match(await content('#scope'), /Layer 1/);
    await click('fold');
    await click('restart');
    await click('zoom', 1);
    assert.equal(await content('#zoom'), '116%');
    await click('reset-camera');
    await click('focus');
    await click('focus');
    await click('labels');
    await page.waitForFunction(
      () => document.querySelector('#labels').hidden || document.querySelectorAll('.sheet-name').length === 0,
    );
    await click('labels');
    console.log('OK layer operations, CSV, matrix results, navigation and camera');
    await view('attention');
    await page.selectOption('#layer', '1');
    await page.selectOption('#head', '2');
    assert.equal(await content('.signal h3'), 'Reading head 3');
    await click('mute');
    assert.equal(await content('.badge'), '1 muted');
    await click('mute');
    await view('lab');
    await page.locator('#suggestion button').waitFor();
    assert.equal(await page.evaluate(() => noWorkers), false);
    assert.equal(await page.evaluate(() => scan.logits.filter(Boolean).length), 40);
    await click('mute', 3);
    assert.equal(await content('.rankings span'), 'friend');
    assert.equal(await content('.rankings span:nth-child(3)'), '33.4%');
    await click('mute', 11);
    assert.equal(await content('.badge'), '2 muted');
    await click('restore');
    assert.equal(await content('.rankings span'), 'mom');
    await click('temperature');
    await page.locator('#temperature').press('Home');
    assert.equal(await content('#temp-val'), '0.1');
    await click('reset-temp');
    await click('close');
    await view('model');
    await click('append', 374);
    assert.equal(await content('.chip.chosen'), 'friend');
    await click('undo');
    await page.locator('.chips [data-value="4"]').click();
    await page.locator('.append').click();
    await click('undo');
    assert.equal(await page.locator('.chip').count(), 6);
    assert.equal(await content('.chip.chosen'), 'Lily');
    console.log('OK attention, interventions, temperature, appending and branching');
    await click('edit');
    await page.locator('textarea').fill('a'.repeat(650));
    assert.equal(await page.locator('form button').isDisabled(), true);
    await page.locator('textarea').fill('Once upon a');
    await page.locator('form button').click();
    assert.equal(await content('.rankings span'), 'time');
    await page.selectOption('#speed', '4');
    await click('play');
    await page.waitForFunction(() => document.querySelectorAll('.chip').length >= 4);
    await click('play');
    assert.equal(await content('.chip.chosen'), 'time');
    await page.selectOption('#step-size', 'Token');
    await click('move', 1);
    assert.equal(await content('.chip.chosen'), ',');
    await click('examples');
    await click('example', 0);
    await click('guide');
    await click('demo', 1);
    assert.equal(await content('.rankings span'), 'friend');
    await click('restore');
    await view('model');
    await click('about');
    await press('Escape');
    await click('keys');
    await press('Escape');
    console.log('OK prompt editing, examples, generation, playback, guide and keys');
    await view('model');
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.match(await page.getAttribute('#world', 'data-renderer'), /Three.js/);
    await click('follow');
    assert.equal(await find('follow').getAttribute('aria-pressed'), 'true');
    await click('stage', 4);
    await click('follow');
    await click('lens', 'heads');
    await page.waitForTimeout(550);
    await page.selectOption('#scene-layer', '1');
    await page.selectOption('#scene-head', '3');
    assert.equal(await page.locator('.head-tag').count(), 8);
    await click('mute', 3);
    assert.equal(await content('.rankings span'), 'friend');
    await click('mute', 3);
    await click('lens', 'weights');
    await page.waitForTimeout(520);
    assert.equal(await page.locator('.weight-tag').count(), 7);
    await click('weight-row', 'down');
    assert.equal(await page.locator('.product tbody tr').count(), 172);
    await press('Escape');
    await click('lens', 'flow');
    await page.waitForTimeout(550);
    const bounds = await page.locator('#world').boundingBox();
    const stage = await page.locator('.sheet-name[data-value="3"]').boundingBox();
    await page.mouse.click(stage.x + stage.width / 2, bounds.y + bounds.height / 2);
    assert.match(await content('#scope'), /Layer 3/);
    await click('fold');
    await page.waitForTimeout(530);
    const layer2 = await page.locator('.sheet-name[data-value="2"]').boundingBox();
    await page.mouse.move(layer2.x + layer2.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.wheel(0, -310);
    await page.waitForSelector('[data-do=fold]');
    await page.waitForTimeout(550);
    await page.mouse.wheel(0, 280);
    await page.waitForSelector('[data-do=fold]', { state: 'detached' });
    console.log('OK Three.js, follow, head drilldown, ablation, weight rows and 3D picking');
    await view('systems');
    for (const name of [
      'reasoning',
      'agents',
      'coding',
      'tools',
      'robotics',
      'retrieval',
      'vision',
      'training',
    ]) {
      await click('topic', name);
      await page.locator('.lab-ticks button').last().click();
      assert.ok((await content('#step-notes h2')).length);
      await click('sys-choice', 1);
      if (name === 'robotics') {
        assert.match(await content('#step-notes'), /No movement/);
        await click('sys-choice', 0);
        await click('sys-alt', 1);
        assert.match(await content('#step-notes'), /Missed target/);
        await click('arm-fit');
      }
      if (name === 'tools') {
        assert.match(await content('#step-notes'), /Reject/);
        await page.fill('#sys-entry', '{"quantity":7,"unitCents":250}');
        await page.click('#sys-custom button');
        assert.match(await content('#step-notes'), /17.50/);
      }
      if (name === 'retrieval') {
        await page.fill('#sys-entry', '<i>unmatched</i>');
        await page.click('#sys-custom button');
        assert.match(await content('#step-notes'), /No match/);
        assert.equal(await page.locator('.docs-lab h2 i').count(), 0);
      }
    }
    await click('sys-play');
    await page.waitForTimeout(1260);
    await click('sys-play');
    assert.match(await content('#step-notes h2'), /Update 1/);
    await click('sys-help');
    await press('Escape');
    console.log('OK all eight interactive lessons, user input, budget and range checks');
    for (const [width, height] of [
      [1920, 1080],
      [1440, 900],
      [1280, 720],
      [1024, 768],
      [910, 700],
      [768, 1024],
      [390, 844],
      [320, 640],
    ]) {
      await page.setViewportSize({ width, height });
      for (const mode of ['model', 'attention', 'lab', 'systems']) {
        await view(mode);
        await page.waitForTimeout(65);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.equal(overflow, 0, mode + ' width overflow ' + overflow + ' at ' + width);
      }
    }
    console.log('OK offline desktop, tablet and phone widths');
    await view('model');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === 'webgl2' ? null : real.call(this, type, ...args);
      };
    });
    await page.reload();
    await page.waitForSelector('.sheet-name');
    assert.equal(await page.locator('#lenses').isVisible(), false);
    assert.equal(await content('.rankings span'), 'mom');
    console.log('OK Canvas fallback without WebGL');
    assert.deepEqual(issues, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
