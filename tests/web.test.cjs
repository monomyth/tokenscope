const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '../web/', f));
const { expression, executeTool, template, topics } = new Function(
  read('tools.js').toString() + ';return {expression,executeTool,template,topics}',
)();
test('browser tools enforce model boundaries and reset for each agent', () => {
  const inventory = { parcel: 0, shelf: 2, inspected: false },
    ctx = { inventory, topic: 'agents' };
  const call = (name, args = {}) => executeTool(ctx, name, args);
  assert.throws(() => call('pack', { quantity: 4 }));
  assert.throws(() => call('calculate', { expression: '42' }));
  assert.throws(() => call('restock', { quantity: '4' }));
  assert.deepEqual(call('restock', { quantity: 2 }), { available: 4 });
  assert.deepEqual(call('pack', { quantity: 4 }), { packed: 4, remaining: 0 });
  assert.deepEqual(call('inspect_parcel'), { in_parcel: 4, remaining: 0 });
  assert.ok(inventory.inspected);
  assert.match(
    template(
      [{ content: topics.agents.instruction }, { role: 'user', content: 'a<|end_of_text|>b' }],
      topics.agents.tools,
    ),
    /a< \|end_of_text\|>b/,
  );
});
test('arithmetic stays in the expression parser', () => {
  assert.equal(expression('n * (n >= 10 ? 90 : 100)', 11), 990);
  assert.equal(expression('5 * (3 + 9) / 2'), 30);
  for (const s of ['fetch(url)', 'n;alert(1)', '1/0', 'n.constructor', 'n=>n'])
    assert.throws(() => expression(s, 10));
});
test('WebAssembly reads Q4_K and Q6_K blocks and preserves independent rows', async () => {
  const { instance } = await WebAssembly.instantiate(read('matmul.wasm'));
  const { memory, initialize, __heap_base, project } = instance.exports;
  initialize();
  memory.grow(1);
  const w = __heap_base.value,
    x = w + 1024,
    y = x + 2048;
  const input = new Float32Array(memory.buffer, x, 512);
  input.fill(1, 0, 256);
  input.fill(2, 256);
  const out = new Float32Array(memory.buffer, y, 4);
  const raw = new Uint8Array(memory.buffer, w, 1024);
  for (const s of [0, 144]) {
    raw[s + 1] = 60;
    raw[s + 3] = 60;
    raw.fill(1, s + 4, s + 12);
    raw.fill(17, s + 12, s + 16);
    raw.fill(s ? 0x53 : 0x42, s + 16, s + 144);
  }
  project(w, 12, x, y, 256, 2, 2);
  assert.deepEqual([...out], [512, 768, 1024, 1536]);
  raw.fill(0);
  for (const s of [0, 210]) {
    raw[s + 209] = 60;
    raw.fill(s ? 255 : 1, s + 192, s + 208);
    raw.fill(0xaa, s + 128, s + 192);
    raw.fill(0x42, s, s + 128);
  }
  project(w, 14, x, y, 256, 2, 2);
  assert.deepEqual([...out], [768, -768, 1536, -1536]);
});
