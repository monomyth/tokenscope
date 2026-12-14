const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const createModel = require('../src/engine.js');
const read = (name) => Uint8Array.from(readFileSync(path.join(__dirname, '../model/', name + '.bin'))).buffer;
const m = createModel(read('stories260K'), read('tok512'));
const prompt = 'One day, Lily saw her';
const tokens = [1, 385, 328, 432, 317, 394, 311];
const trace = m.run(tokens);
const close = (x, y, tol = 1e-5) => assert.ok(Math.abs(x - y) < tol, x + ' vs ' + y);

test('checkpoint shape, tokenizer and byte fallback', () => {
  assert.equal(m.params, 260032);
  assert.deepEqual(m.encode(prompt), tokens);
  for (const text of [prompt, '', '  leading spaces', 'A little 🐘\nwas happy!', '␣ á🙂 café 世界']) {
    assert.equal(m.decode(m.encode(text)), text);
  }
});
test('causal mask, head geometry and residual additions at every position', () => {
  for (let i = 0; i < tokens.length; i++) {
    const state = trace[i];
    for (const b of state.layers) {
      assert.equal(b.attention.length, 8);
      assert.equal(b.k.length, 32);
      assert.equal(b.v.length, 32);
      assert.equal(b.active.length, 172);
      for (const row of b.attention) {
        assert.equal(row.length, i + 1);
        close(
          row.reduce((a, x) => a + x, 0),
          1,
        );
      }
      b.output.forEach((n, j) => close(n, b.input[j] + b.att[j] + b.ff[j]));
    }
    assert.deepEqual(state.logits, m.run(tokens.slice(0, i + 1)).at(-1).logits);
  }
});
test('baseline and ablation match independent batched NumPy forward passes', () => {
  const altered = m.run(tokens, new Set([3]));
  for (const item of altered) assert.ok(item.layers[0].mix.slice(24, 32).every((x) => x === 0));
  for (const [history, expected, pm, pf] of [
    [
      trace,
      [-16.31219452, -0.92497755, -16.31132734, 8.43746497, 14.65504153, 14.30259694, -13.17243978],
      0.38625173,
      0.27152242,
    ],
    [
      altered,
      [-16.82299081, -1.21527465, -16.82210616, 8.42148604, 14.17411191, 14.42173059, -13.68840992],
      0.2608618,
      0.3341565,
    ],
  ]) {
    const { logits } = history.at(-1);
    [0, 1, 100, 300, 357, 374, 511].forEach((j, i) => close(logits[j], expected[i]));
    const p = m.softmax(logits);
    close(p[357], pm);
    close(p[374], pf);
    close(
      p.reduce((a, x) => a + x, 0),
      1,
    );
    assert.ok(m.softmax(logits, 0.4).every(Number.isFinite));
  }
});
test('greedy output matches the published TinyStories opening', () => {
  const ids = [1],
    history = m.run(ids);
  for (let i = 0; i < 55; i++) {
    const scores = history.at(-1).logits;
    ids.push(scores.indexOf(Math.max(...scores)));
    history.push(m.step(history, ids.at(-1)));
  }
  assert.ok(
    m
      .decode(ids)
      .startsWith(
        'Once upon a time, there was a little girl named Lily. She loved to play outside in the park. One day, she saw a big, red ball.',
      ),
  );
});
test('reusing unaffected layers gives identical results for all 40 interventions', () => {
  const baseline = trace.at(-1).logits.slice();
  for (let i = 0; i < 40; i++) {
    const muted = new Set([i]);
    const direct = m.run(tokens, muted);
    const cached = m.run(tokens, muted, trace);
    assert.deepEqual(cached.at(-1).logits, direct.at(-1).logits);
    assert.deepEqual(cached.at(-1).layers[i >> 3].mix, direct.at(-1).layers[i >> 3].mix);
  }
  const several = new Set([19, 25, 26, 37]);
  assert.deepEqual(m.run(tokens, several, trace).at(-1).logits, m.run(tokens, several).at(-1).logits);
  assert.deepEqual(trace.at(-1).logits, baseline);
});
test('fast scan matches full forward passes for every head', () => {
  for (let i = 0; i < 40; i++)
    assert.deepEqual(m.scanHead(trace, i), m.run(tokens, new Set([i])).at(-1).logits);
});
