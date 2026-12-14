// The worker has no arbitrary program executor. Tool requests are data and
// can only select from this per-topic set of bounded, in-memory operations.
function schema(name, description, fields = []) {
  const properties = {};
  for (const [key, type, description] of fields) properties[key] = { description, type };
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: {
        additionalProperties: false,
        properties,
        required: Object.keys(properties),
        type: 'object',
      },
    },
  };
}
const quantity = ['quantity', 'integer', 'Number of kits, from 1 to 1000'];
const calculator = schema('calculate', 'Compute the numeric answer for an arithmetic expression.', [
  ['expression', 'string', 'Use numbers, parentheses and + - * / % only'],
]);
const topics = {
  agents: {
    instruction:
      "You are an inventory agent. Use the inventory tools to actually fulfill the user's order, one action per turn. Always read stock first. Order only the shortfall if needed. Pack the requested quantity once, then inspect the parcel to verify it. Use the tool results rather than guessing. Finish immediately after verification with one concise sentence. The inventory exists only for this session.",
    tools: [
      schema('stock', 'Read the current number of available kits.'),
      schema('restock', 'Add the exact shortfall to available stock.', [quantity]),
      schema('pack', 'Transfer the requested number of kits from shelf into the parcel.', [quantity]),
      schema('inspect_parcel', 'Check the number of packed kits to verify the order.'),
    ],
  },
  reasoning: {
    instruction:
      'Provide a short proposed answer and one independently checkable equation or reason. If a calculator is available and arithmetic is needed, call it for the final numeric expression. Do not write a scratchpad. Use at most 70 words.',
    tools: [calculator],
  },
  coding: {
    instruction:
      'Write the requested code. For the kit price task only, call test_price with a single numeric expression using n, the number of kits, before giving your final function. Use the test feedback to fix failures. Finish with a concise code block and factual test status. For other tasks give clean, complete code and do not claim it was executed.',
    tools: [
      schema(
        'test_price',
        'Execute the proposed price in cents per order against 5 test cases. Kits cost 100 cents each, or 90 cents each for the entire order at n >= 10. Supply just the expression. No return keyword or function wrapper.',
        [
          [
            'expression',
            'string',
            'Numeric expression for the total. Use only n, numbers, parentheses, + - * /, comparisons and JavaScript ternary ?:',
          ],
        ],
      ),
    ],
  },
  tools: {
    instruction:
      'Use a matching tool to answer the request. The quote tool takes an integer price in cents. The calculator takes arithmetic expressions. Report the returned result concisely, in the requested units. Do not fabricate tool results.',
    tools: [
      schema('quote', 'Multiply quantity by unit price and return the total in cents.', [
        quantity,
        ['unit_cents', 'integer', 'Price of one item in cents, 0 to 1000000'],
      ]),
      calculator,
    ],
  },
  retrieval: {
    instruction:
      'Call search_notes with a short search phrase for the question. Answer using only the matching notes and cite their IDs. If the answer is missing, say so.',
    tools: [
      schema('search_notes', 'Search the local store policies for words in the query.', [
        ['query', 'string', 'Short question or search phrase'],
      ]),
    ],
  },
  robotics: {
    instruction:
      'Call check_reach for the requested gripper coordinates in meters, with the arm shoulder at (0,0,0). Use the returned joint data. State whether the mathematical target is reachable and explain the distance constraint. This is a kinematic analysis only. Never claim any physical action. Keep your answer under 65 words, plain text, no LaTeX.',
    tools: [
      schema(
        'check_reach',
        'Check two-link inverse kinematics for a target in meters.',
        ['x', 'y', 'z'].map((k) => [k, 'number', 'Target ' + k + ' in meters']),
      ),
    ],
  },
  training: {
    instruction:
      'Use train_line to fit y = w*x using the requested learning rate and number of updates. Use 0.06 and 8 updates if omitted. Explain from the returned measurements whether loss decreased. Do not guess the results.',
    tools: [
      schema('train_line', 'Fit a scalar to (1,2), (2,4), (3,6) by gradient descent from w=0.35.', [
        ['rate', 'number', 'Learning rate, from 0.001 to 0.3'],
        ['updates', 'integer', 'Step count, from 1 to 32'],
      ]),
    ],
  },
};
function expression(input, n) {
  if (input.length > 220) throw Error('Expression too long');
  let pos = 0;
  const take = (k) => {
    while (/\s/.test(input[pos] || '')) pos++;
    if (!input.startsWith(k, pos)) return false;
    pos += k.length;
    return true;
  };
  function parse(min = 0, depth = 0) {
    if (depth > 30) throw Error('Expression too deep');
    let x;
    if (take('(')) {
      x = parse(0, depth + 1);
      if (!take(')')) throw Error('Missing )');
    } else if (n !== undefined && take('n')) x = n;
    else if (take('-')) x = -parse(5, depth + 1);
    else {
      const digits = input.slice(pos).match(/^(?:\d+\.?\d*|\.\d+)/)?.[0];
      if (!digits) throw Error('Expected a numeric expression');
      pos += digits.length;
      x = Number(digits);
    }
    for (;;) {
      if (!min && take('?')) {
        const yes = parse(0, depth + 1);
        if (!take(':')) throw Error('Missing :');
        const no = parse(0, depth + 1);
        x = x ? yes : no;
        break;
      }
      const op = [
        ['===', 1],
        ['==', 1],
        ['!=', 1],
        ['>=', 2],
        ['<=', 2],
        ['>', 2],
        ['<', 2],
        ['+', 3],
        ['-', 3],
        ['*', 4],
        ['/', 4],
        ['%', 4],
      ].find(([s, k]) => k >= min && take(s));
      if (!op) break;
      const y = parse(op[1] + 1, depth + 1);
      switch (op[0]) {
        case '+':
          x += y;
          break;
        case '-':
          x -= y;
          break;
        case '*':
          x *= y;
          break;
        case '/':
          x /= y;
          break;
        case '%':
          x %= y;
          break;
        case '>=':
          x = +(x >= y);
          break;
        case '<=':
          x = +(x <= y);
          break;
        case '>':
          x = +(x > y);
          break;
        case '<':
          x = +(x < y);
          break;
        case '!=':
          x = +(x !== y);
          break;
        default:
          x = +(x === y);
      }
    }
    if (!Number.isFinite(x) || Math.abs(x) > 1e15) throw Error('Invalid result');
    return x;
  }
  const value = parse();
  if (input.slice(pos).trim()) throw Error('Unsupported expression syntax');
  return value;
}
function executeTool(session, name, args) {
  const tool = topics[session.topic].tools.find((t) => t.function.name === name);
  if (!tool || !args || Array.isArray(args) || typeof args !== 'object')
    throw Error('Unavailable tool or invalid arguments');
  const fields = tool.function.parameters.properties;
  if (Object.keys(args).length !== Object.keys(fields).length) throw Error('Unexpected arguments');
  for (const [key, { type }] of Object.entries(fields)) {
    const v = args[key];
    if (
      type === 'integer'
        ? !Number.isSafeInteger(v)
        : type === 'number'
          ? !Number.isFinite(v) || Math.abs(v) > 1e6
          : typeof v !== 'string' || !v.trim() || v.length > 600
    )
      throw Error('Invalid ' + key);
  }
  const { quantity: q, unit_cents: price, rate, updates, x, y, z } = args;
  if (q !== undefined && (q < 1 || q > 1000)) throw Error('Invalid quantity');
  const inv = session.inventory;
  switch (name) {
    case 'stock':
      return { available: inv.shelf };
    case 'restock':
      inv.shelf += q;
      return { available: inv.shelf };
    case 'pack':
      if (q > inv.shelf) throw Error('Only ' + inv.shelf + ' kits available. Restock the difference.');
      if (inv.parcel) throw Error('Parcel already packed. Inspect the parcel.');
      inv.shelf -= q;
      inv.parcel = q;
      inv.inspected = false;
      return { packed: q, remaining: inv.shelf };
    case 'inspect_parcel':
      inv.inspected = true;
      return { in_parcel: inv.parcel, remaining: inv.shelf };
    case 'quote':
      if (price < 0 || price > 1000000) throw Error('Invalid unit price');
      return { total_cents: price * q };
    case 'calculate':
      return { value: expression(args.expression) };
    case 'test_price': {
      const tests = [1, 9, 10, 11, 25].map((n) => ({
        actual: expression(args.expression, n),
        expected: n * (n >= 10 ? 90 : 100),
        n,
      }));
      return {
        passed: tests.filter((t) => Math.abs(t.actual - t.expected) < 1e-8).length,
        tests,
        total: tests.length,
      };
    }
    case 'train_line': {
      if (rate < 0.001 || rate > 0.3 || updates < 1 || updates > 32)
        throw Error('Training parameters outside limits');
      let w = 0.35;
      const losses = [];
      for (let i = 0; i <= updates; i++) {
        losses.push(((w - 2) ** 2 * 14) / 3);
        if (i < updates) w -= (rate * (w - 2) * 28) / 3;
      }
      return { weight: w, initial_loss: losses[0], final_loss: losses.at(-1), losses };
    }
    case 'check_reach': {
      const r = Math.hypot(x, z),
        d = Math.hypot(r, y),
        a = 1.3,
        b = 1.2;
      const result = {
        distance_m: d,
        min_m: 0.1,
        max_m: 2.5,
        link_lengths_m: [a, b],
        reachable: d >= 0.1 && d <= 2.5,
      };
      if (result.reachable) {
        const e = Math.acos(Math.min(1, Math.max(-1, (d * d - a * a - b * b) / (2 * a * b)))),
          deg = 180 / Math.PI;
        result.angles_deg = {
          yaw: Math.atan2(x, z) * deg,
          shoulder: (Math.atan2(y, r) - Math.atan2(b * Math.sin(e), a + b * Math.cos(e))) * deg,
          elbow: e * deg,
        };
      }
      return result;
    }
    case 'search_notes': {
      const words = (s) =>
        new Set((s.toLowerCase().match(/[a-z0-9]+/g) || []).map((w) => w.replace(/s$/, '')));
      const query = words(args.query);
      const matches = [
        'Returns are accepted within 30 days with the receipt.',
        'Orders ship in two business days.',
        'A receipt is emailed after payment.',
        'Store credit expires one year after purchase.',
      ]
        .map((text, i) => {
          const terms = words(text),
            shared = [...terms].filter((t) => query.has(t) && t.length > 2);
          return {
            id: 'D' + (i + 1),
            text,
            cosine: shared.length / Math.sqrt(terms.size * Math.max(1, query.size)),
          };
        })
        .filter((t) => t.cosine > 0)
        .sort((a, b) => b.cosine - a.cosine)
        .slice(0, 2);
      return { model: 'word overlap', matches };
    }
    default:
      throw Error('Unknown tool');
  }
}
function template(messages, tools) {
  let system = messages[0].content;
  if (tools.length)
    system +=
      '\n\nYou are a helpful assistant with access to the following tools. You may call one or more tools to assist with the user query.\n\nYou are provided with function signatures within <tools></tools> XML tags:\n<tools>\n' +
      tools.map((t) => JSON.stringify(t)).join('\n') +
      '\n</tools>\n\nFor each tool call, return a json object with function name and arguments within <tool_call></tool_call> XML tags:\n<tool_call>\n{"name": <function-name>, "arguments": <args-json-object>}\n</tool_call>. If a tool does not exist in the provided list of tools, notify the user that you do not have the ability to fulfill the request.';
  const prefix = (role) => '<|start_of_role|>' + role + '<|end_of_role|>',
    end = '<|end_of_text|>\n';
  let text = prefix('system') + system + end;
  for (let i = 1; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === 'tool') {
      if (messages[i - 1].role !== 'tool') text += prefix('user');
      text += '\n<tool_response>\n' + m.content + '\n</tool_response>';
      if (messages[i + 1]?.role !== 'tool') text += end;
    } else if (m.role === 'assistant') {
      text += prefix('assistant') + m.content;
      for (const [j, call] of m.calls.entries()) {
        if (m.content || j) text += '\n';
        text +=
          '<tool_call>\n{"name": ' +
          JSON.stringify(call.name) +
          ', "arguments": ' +
          JSON.stringify(call.args) +
          '}\n</tool_call>';
      }
      text += end;
    } else
      text +=
        prefix('user') + m.content.replaceAll('<|', '< |').replaceAll('<tool_call>', '<tool call>') + end;
  }
  return text + prefix('assistant');
}
