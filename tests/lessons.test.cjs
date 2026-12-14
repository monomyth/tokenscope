const test = require('node:test');
const assert = require('node:assert/strict');
const run = require('../src/lessons.js');
const armIK = require('../src/robot.js');
const last = (name, cfg) => run(name, cfg).steps.at(-1);
test('route search compares alternatives and respects blocked edges', () => {
  assert.deepEqual(last('reasoning').draw.route, [0, 2, 3, 5]);
  assert.equal(last('reasoning').values['Total cost'], 5);
  assert.deepEqual(last('reasoning', { choice: 1 }).draw.route, [0, 1, 3, 5]);
  assert.equal(last('reasoning', { choice: 1 }).values['Total cost'], 8);
});
test('agent enforces its call budget and verifies the order', () => {
  assert.equal(last('agents').values.Observation, 'Verified');
  assert.equal(last('agents', { alt: 1 }).draw.packed, 0);
  const unchecked = last('agents', { choice: 1, alt: 1 });
  assert.equal(unchecked.draw.packed, 2);
  assert.equal(unchecked.values.Observation, 'Unverified');
  for (const choice of [0, 1])
    for (const alt of [0, 1])
      for (const { draw } of run('agents', { choice, alt }).steps) {
        assert.ok(draw.calls <= draw.budget && draw.shelf >= 0 && draw.packed <= draw.order);
      }
});
test('a test suite can miss a boundary defect', () => {
  assert.equal(run('coding').steps[1].values.Passed, '2 / 3');
  assert.equal(run('coding', { alt: 1 }).steps[1].values.Passed, '2 / 2');
  assert.equal(last('coding').values.Passed, '3 / 3');
});
test('tool validates before any arithmetic', () => {
  assert.equal(last('tools').values.Returned, 'Total $5.00');
  for (const json of [
    '[1,2]',
    '{',
    '{}',
    'null',
    '{"quantity":1,"unitCents":5,"unexpected":1}',
    '{"quantity":1,"unitCents":-2}',
    '{"quantity":1.5,"unitCents":5}',
    '{"quantity":"3","unitCents":5}',
  ]) {
    assert.equal(last('tools', { json }).values.Valid, 'No');
  }
});
test('ranking, abstention and top-k limits', () => {
  assert.equal(last('retrieval').values.Source, 'Document 1');
  assert.equal(last('retrieval', { query: 'asteroid' }).values.Source, 'None');
  assert.equal(last('retrieval', { alt: 1 }).draw.take.length, 1);
});
test('Sobel filters distinguish orthogonal edges', () => {
  assert.deepEqual(last('vision').draw.output[0], [4, 4, 0]);
  assert.deepEqual(last('vision', { alt: 1 }).draw.output.flat(), Array(9).fill(0));
  assert.equal(last('vision', { choice: 1, alt: 1 }).draw.output[0][0], 4);
});
test('the smaller step converges and the biggest diverges', () => {
  assert.ok(last('training').draw.loss < 0.001);
  assert.ok(last('training', { choice: 2 }).draw.loss > run('training').steps[0].draw.loss);
});
test('arm preserves link lengths throughout both trajectories and rejects unreachable goals', () => {
  const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  for (const alt of [0, 1]) {
    const steps = run('robotics', { alt }).steps;
    for (let i = 1; i < steps.length; i++) {
      const a = steps[i - 1].draw,
        b = steps[i].draw;
      for (let j = 0; j <= 30; j++) {
        const p = a.p.map((v, k) => v + ((b.p[k] - v) * j) / 30);
        const { base, elbow, wrist } = armIK(p, b.parts, b.base, b.tool);
        assert.ok(Math.abs(dist(base, elbow) - b.parts[0]) < 1e-8);
        assert.ok(Math.abs(dist(wrist, elbow) - b.parts[1]) < 1e-8);
      }
    }
    const end = steps.at(-1);
    assert.equal(end.values.Result, alt ? 'Missed target' : 'On target');
    assert.ok(Math.abs(dist(end.draw.cube, end.draw.to) - (alt ? 0.39 : 0)) < 1e-8);
  }
  assert.equal(last('robotics', { choice: 1 }).values.Result, 'No movement');
  assert.equal(armIK([2.95, 0.28, 0.75], [1.3, 1.2], 0.55, 0.41), null);
});
