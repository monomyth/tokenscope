// All examples below are local, inspectable algorithms, independent of the
// story transformer's logits. Each returns immutable observations for replay.
function lessonRun(id, cfg = {}) {
  const { choice = 0, alt = 0 } = cfg;
  const steps = [];
  const add = (name, why, values, draw) => steps.push({ name, why, values, draw });
  const lesson = (title, type, question, connection, choices, extras = [], exercise = '') => ({
    id,
    title,
    type,
    question,
    connection,
    choices,
    extras,
    exercise,
    steps,
  });
  if (id === 'reasoning') {
    const points = [
      [79, 181],
      [245, 73],
      [245, 280],
      [486, 73],
      [486, 280],
      [663, 181],
    ];
    const edges = [
      [0, 1, 3],
      [0, 2, 2],
      [1, 3, 3],
      [2, 4, 6],
      [2, 3, 1],
      [3, 5, 2],
      [4, 5, 2],
    ];
    const names = 'ABCDEF',
      dist = [0, Infinity, Infinity, Infinity, Infinity, Infinity],
      via = [],
      done = [];
    const route = (i) => (via[i] === undefined ? [i] : [...route(via[i]), i]);
    const snapshot = (i) => ({
      points,
      edges,
      names,
      done: [...done],
      dist: [...dist],
      active: i,
      route: route(i),
      closed: !!choice,
    });
    add(
      'Define the goal',
      'Find the cheapest route from A to F. Each edge costs the number printed beside it. Start with a known cost of zero at A.',
      { Start: 'A', Goal: 'F', 'Shortcut C → D': choice ? 'Closed' : 'Open' },
      snapshot(0),
    );
    for (let n = 0; n < 6; n++) {
      const next = dist
        .map((_, i) => i)
        .filter((i) => !done.includes(i))
        .sort((a, b) => dist[a] - dist[b])[0];
      done.push(next);
      if (next === 5) {
        const path = route(next)
          .map((i) => names[i])
          .join(' → ');
        add(
          'Verify the route',
          'F now has the lowest unsettled cost. With nonnegative edges, another path cannot make it cheaper. Follow the stored predecessors back to A.',
          { Route: path, 'Total cost': dist[next], 'Settled nodes': done.length },
          snapshot(next),
        );
        break;
      }
      const updates = [];
      edges.forEach(([a, b, c], k) => {
        if (choice && k === 4) return;
        const to = a === next ? b : b === next ? a : -1;
        if (to < 0 || done.includes(to)) return;
        if (dist[to] > dist[next] + c) {
          dist[to] = dist[next] + c;
          via[to] = next;
          updates.push(names[to] + ' = ' + dist[to]);
        }
      });
      add(
        'Visit ' + names[next],
        'Choose the unvisited node with the lowest known cost. ' +
          (updates.length
            ? 'Update a neighbor only when the route through ' + names[next] + ' costs less.'
            : 'No neighboring cost improves from here.'),
        {
          'Current cost': dist[next],
          Updates: updates.join(', ') || 'None',
          Settled: done.map((i) => names[i]).join(', '),
        },
        snapshot(next),
      );
    }
    return lesson(
      'Find the least costly route',
      'Dijkstra search',
      'How does one blocked shortcut change the solution?',
      'A planner can run this search and return a verifiable path to a language model. Each step here is an observable operation of the search algorithm.',
      ['Bridge open', 'Bridge closed'],
      [],
      'Close C → D and compare the final cost.',
    );
  }
  if (id === 'agents') {
    const order = [4, 2][choice],
      budget = [4, 2][alt];
    let shelf = 2,
      packed = 0,
      calls = 0,
      observed = null;
    const event = (name, why, node, call, result) =>
      add(
        name,
        why,
        { Action: call, Observation: result, 'Calls left': budget - calls },
        { shelf, packed, order, budget, calls, node },
      );
    event(
      'Set the goal',
      'Pack exactly ' +
        order +
        ' kits. The controller must check inventory and verify the result before reporting success.',
      0,
      'Start',
      'Inventory unknown',
    );
    while (true) {
      if (calls === budget) {
        event(
          'Stop at the limit',
          'The controller has no tool calls left. Without a final check it reports an incomplete task, even if the kits were packed.',
          5,
          'Stop',
          'Unverified',
        );
        break;
      }
      calls++;
      if (observed === null) {
        observed = shelf;
        event(
          'Read inventory',
          'The controller requests stock from a local inventory object. The result becomes part of its working state.',
          1,
          'stock()',
          'Available ' + observed,
        );
      } else if (observed < order && !packed) {
        const amount = order - observed;
        shelf += amount;
        observed = shelf;
        event(
          'Restock the shortfall',
          'The current stock cannot fill the order. Request the exact difference, then use the quantity returned by the tool.',
          2,
          'restock(' + amount + ')',
          'Available ' + observed,
        );
      } else if (!packed) {
        shelf -= order;
        packed += order;
        observed = shelf;
        event(
          'Pack the order',
          'Available stock is sufficient. The tool changes both the shelf count and the contents of the parcel.',
          3,
          'pack(' + order + ')',
          'Packed ' + packed,
        );
      } else {
        const ok = packed === order;
        event(
          'Verify completion',
          'Compare the parcel count with the original goal. The controller finishes only when the tool confirms a match.',
          4,
          'inspectParcel()',
          ok ? 'Verified' : 'Mismatch',
        );
        break;
      }
    }
    return lesson(
      'Fulfill an order',
      'Rule-based agent',
      'Can the controller finish before it runs out of tool calls?',
      'An agent repeats observe, choose, act and check. Here explicit rules choose each action. A language model could choose among the same tools, with the host enforcing the budget.',
      ['4 kits', '2 kits'],
      ['4 calls', '2 calls'],
      'Limit the budget to two calls. Compare packed and verified.',
    );
  }
  if (id === 'coding') {
    const isFixed = choice === 1,
      validate = alt === 0;
    const samples = validate ? [9, 10, 11] : [9, 11];
    const run = (fixed) =>
      samples.map((n) => ({
        n,
        expected: n >= 10 ? n * 90 : n * 100,
        actual: n * (fixed ? (n >= 10 ? 90 : 100) : n > 10 ? 90 : 100),
      }));
    const view = (fixed, results = []) => ({
      code: 'return count ' + (fixed ? '>=' : '>') + ' 10 ? 90 * count : 100 * count',
      results,
      samples,
      fixed,
    });
    const before = run(isFixed),
      after = run(true),
      fail = before.find((t) => t.actual !== t.expected);
    add(
      'Read the requirement',
      'Each kit costs 100 cents. Orders of 10 or more cost 90 cents per kit. The equality case distinguishes two similar conditions.',
      { Threshold: 10, 'Unit price': '100¢', Discount: '10%' },
      view(isFixed),
    );
    add(
      'Run the tests',
      'Evaluate the selected function for each quantity and compare it with the stated requirement.',
      {
        Passed: before.filter((r) => r.expected === r.actual).length + ' / ' + before.length,
        'Boundary tested': validate ? 'Yes' : 'No',
      },
      view(isFixed, before),
    );
    add(
      fail ? 'Reproduce the failure' : 'Check test coverage',
      fail
        ? 'At exactly 10, the strict greater-than condition still charges full price. A failing input gives the patch a target.'
        : validate
          ? 'The boundary case is present and all three tests pass.'
          : 'Both implementations pass these tests. The suite leaves out the one quantity where their results differ.',
      { 'At 10 kits': isFixed ? '900¢' : '1,000¢', Expected: '900¢' },
      view(isFixed, before),
    );
    add(
      fail ? 'Patch the comparison' : 'Review the condition',
      fail
        ? 'Include equality in the discount condition. This selects another local implementation, leaving the other branch intact.'
        : 'Compare the condition with the wording “10 or more”. Including equality is required even if the current tests are green.',
      { Candidate: '>= 10', 'Change needed': isFixed ? 'No' : 'Yes' },
      view(true),
    );
    add(
      'Rerun the tests',
      'The patched function is executed again. ' +
        (validate
          ? 'The suite now checks below, at and above the threshold.'
          : 'Add the missing boundary case to prove the discount starts at ten.'),
      {
        Passed: after.filter((r) => r.expected === r.actual).length + ' / ' + after.length,
        'Boundary covered': validate ? 'Yes' : 'No',
      },
      view(true, after),
    );
    return lesson(
      'Fix a boundary bug',
      'Local tests',
      'Can every test pass while the program is still wrong?',
      'A coding agent can propose a change, run a test suite and use failures as observations. This exercise executes two built-in functions without evaluating arbitrary input.',
      ['Original >', 'Patched ≥'],
      ['Include 10', 'Skip 10'],
      'Start with the original and skip 10 to expose a gap in coverage.',
    );
  }
  if (id === 'tools') {
    const text = cfg.json ?? ['{"quantity":4,"unitCents":125}', '{"quantity":"4","unitCents":125}'][choice];
    const schema = 'quote(quantity: integer, unitCents: integer)';
    const draw = (node, output) => ({ node, text, schema, output });
    add(
      'Prepare a call',
      'The host exposes a price quote tool. Arguments arrive as JSON text and must be checked before anything runs.',
      { Tool: 'quote', Required: 'quantity, unitCents' },
      draw(0, 'Waiting'),
    );
    let obj,
      error = '';
    try {
      obj = JSON.parse(text);
    } catch {
      error = 'Invalid JSON';
    }
    if (!error && (!obj || Array.isArray(obj) || typeof obj !== 'object' || Object.keys(obj).length !== 2))
      error = 'Expected exactly two fields';
    if (!error && (!Number.isInteger(obj.quantity) || obj.quantity < 1 || obj.quantity > 1000))
      error = 'quantity must be an integer from 1 to 1000';
    if (!error && (!Number.isInteger(obj.unitCents) || obj.unitCents < 0 || obj.unitCents > 1000000))
      error = 'unitCents must be an integer from 0 to 1000000';
    add(
      error ? 'Reject the arguments' : 'Validate arguments',
      'The host parses JSON and checks names, types and limits. ' +
        (error
          ? 'The function is never invoked. Correct the input to continue.'
          : 'Both fields are valid integers within the allowed ranges.'),
      { Valid: error ? 'No' : 'Yes', Result: error || 'Accepted' },
      draw(1, error || 'Accepted'),
    );
    if (!error) {
      const quote = ({ quantity, unitCents }) => ({ totalCents: quantity * unitCents });
      const result = quote(obj);
      add(
        'Execute the function',
        'The local function multiplies the two integers. Keeping cents as integers avoids fractional-cent rounding.',
        { Quantity: obj.quantity, 'Unit cost': obj.unitCents + '¢', Total: result.totalCents + '¢' },
        draw(2, JSON.stringify(result)),
      );
      const response = 'Total $' + (result.totalCents / 100).toFixed(2);
      add(
        'Return the observation',
        'A caller can use this result when composing an answer. A template formats the result here.',
        { Returned: response, 'Network requests': 0 },
        draw(3, response),
      );
    }
    return lesson(
      'Validate a tool call',
      'Local function',
      'What happens when a number arrives as a string?',
      'A model may propose a tool and arguments. The application decides whether to execute them. Here the only callable function is a local quote calculator.',
      ['Valid call', 'Wrong type'],
      [],
      'Edit the JSON and rerun the call.',
    );
  }
  if (id === 'retrieval') {
    const docs = [
      'Returns are accepted within 30 days with the receipt.',
      'Orders ship in two business days.',
      'A receipt is emailed after payment.',
      'Store credit expires after one year.',
    ];
    const query = cfg.query ?? ['How many days for returns?', 'When does store credit expire?'][choice];
    const tokenize = (t) =>
      t
        .toLowerCase()
        .match(/[a-z0-9]+/g)
        ?.filter(
          (x) => !['a', 'in', 'is', 'the', 'with', 'for', 'does', 'how', 'when', 'many'].includes(x),
        ) || [];
    const sets = docs.map((t) => new Set(tokenize(t))),
      words = [...new Set(tokenize(query))];
    const ranked = sets
      .map((set, i) => {
        const matches = words.filter((w) => set.has(w));
        const score = matches.reduce(
          (v, w) => v + Math.log(5 / (1 + sets.filter((x) => x.has(w)).length)) + 1,
          0,
        );
        return { i, score, matches };
      })
      .sort((a, b) => b.score - a.score || a.i - b.i);
    const take = ranked.filter((t) => t.score > 0).slice(0, alt ? 1 : 2);
    const snap = (phase) => ({ phase, docs, query, ranked, take });
    add(
      'Index the passages',
      'Split four fictional store policies into lower-case terms, dropping common words. Each passage keeps its own set of terms.',
      { Passages: 4, 'Distinct terms': new Set(sets.flatMap((x) => [...x])).size },
      snap(0),
    );
    add(
      'Score each match',
      'A matching word adds 1 + ln(5 / (1 + document frequency)). A rarer match adds more. Each word counts once per passage.',
      { 'Query terms': words.join(', ') || 'None', 'Highest score': ranked[0].score.toFixed(3) },
      snap(1),
    );
    add(
      'Build the context',
      'Keep only positive scores up to the passage limit. The highest scoring passage comes first.',
      { Retrieved: take.length, Limit: alt ? 1 : 2 },
      snap(2),
    );
    add(
      take.length ? 'Quote the source' : 'Abstain',
      take.length
        ? 'Return the top matching passage verbatim. Check whether it actually answers the question. A term match alone cannot guarantee relevance.'
        : 'There are no matching terms, so this example declines to invent a policy.',
      {
        Source: take.length ? 'Document ' + (take[0].i + 1) : 'None',
        Response: take.length ? docs[take[0].i] : 'No match',
      },
      snap(3),
    );
    return lesson(
      'Retrieve supporting evidence',
      'Lexical retrieval',
      'Which passages enter the context before generation?',
      'Retrieval-augmented generation supplies selected passages to a model. This local example demonstrates retrieval and extractive answers. It uses word overlap, so synonyms may miss.',
      ['Returns', 'Store credit'],
      ['Top 2', 'Top 1'],
      'Try a query with no matching words.',
    );
  }
  if (id === 'vision') {
    const image = Array.from({ length: 5 }, (_, y) =>
      Array.from({ length: 5 }, (_, x) => ((choice ? y : x) >= 2 ? 1 : 0)),
    );
    const k = [
      [-1, 0, 1],
      [-2, 0, 2],
      [-1, 0, 1],
    ];
    const filter = alt ? k.map((row, i) => row.map((_, j) => k[j][i])) : k;
    const output = Array.from({ length: 3 }, () => Array(3).fill(null));
    for (let i = 0; i < 9; i++) {
      const y = Math.floor(i / 3),
        x = i % 3;
      const terms = filter.flatMap((r, j) => r.map((n, l) => n * image[y + j][x + l]));
      const sum = terms.reduce((a, b) => a + b, 0);
      output[y][x] = sum;
      add(
        'Patch ' + (i + 1) + ' of 9',
        'Multiply nine input pixels by the matching filter weights, then add. ' +
          (sum
            ? 'The filter responds to this edge.'
            : 'The weighted terms cancel or the patch has no matching edge.'),
        {
          'Patch origin': 'Row ' + (y + 1) + ', column ' + (x + 1),
          'Weighted sums': [0, 3, 6].map((j) => terms[j] + terms[j + 1] + terms[j + 2]).join(', '),
          Output: sum,
        },
        { image, filter, output: output.map((r) => [...r]), x, y },
      );
    }
    return lesson(
      'Detect an edge',
      'Sobel filter',
      'What does a vision filter actually respond to?',
      'This fixed filter illustrates local feature extraction with a stride of one and no padding. A convolutional network can learn its filters. Vision transformers often start with projected image patches instead.',
      ['Vertical edge', 'Horizontal edge'],
      ['X filter', 'Y filter'],
      'Change only the filter orientation. Watch the responses disappear.',
    );
  }
  if (id === 'training') {
    const rate = [0.06, 0.19, 0.24][choice],
      samples = [
        [1, 2],
        [2, 4],
        [3, 6],
      ],
      history = [];
    let weight = 0.35;
    for (let i = 0; i <= 8; i++) {
      const err = samples.map(([x, y]) => weight * x - y);
      const loss = err.reduce((a, e) => a + e * e, 0) / 3;
      const grad = err.reduce((a, e, j) => a + 2 * e * samples[j][0], 0) / 3;
      history.push(loss);
      add(
        'Update ' + i,
        'The prediction is w × x. Measure mean squared error, then subtract the gradient times the learning rate. ' +
          (i && loss > history[i - 1]
            ? 'The step overshot and increased the loss.'
            : 'The target line has slope 2.'),
        {
          Weight: weight.toFixed(4),
          Loss: loss.toFixed(5),
          Gradient: grad.toFixed(4),
          'Learning rate': rate,
        },
        { weight, loss, history: [...history], samples, rate },
      );
      weight -= rate * grad;
    }
    return lesson(
      'Learn a weight',
      'Gradient descent',
      'How can a bigger update make learning worse?',
      'This one-parameter model makes the update visible. A neural network uses gradients for many parameters. This demonstration leaves the bundled transformer weights untouched.',
      ['Rate 0.06', 'Rate 0.19', 'Rate 0.24'],
      [],
      'Compare a stable update with an overshoot.',
    );
  }
  if (id === 'robotics') {
    const start = [-1.49, 0.28, 0.85],
      to = [
        [1.48, 0.28, 0.75],
        [2.95, 0.28, 0.75],
      ][choice],
      bias = 0.39;
    const parts = [1.3, 1.2],
      base = 0.55,
      tool = 0.41;
    const pose = (p, grip, cube, phase) => ({ p, grip, cube, to, parts, base, tool, phase, start });
    const approach = [start[0], 1.1, start[2]],
      lift = [start[0], 1.27, start[2]];
    const reach = (p) => Math.hypot(p[0], p[1] + tool - base, p[2]);
    const error = alt ? bias : 0;
    const drop = [to[0], to[1], to[2] + error],
      over = [drop[0], 1.27, drop[2]];
    const distance = Math.max(reach(drop), reach(over));
    const possible = distance <= parts[0] + parts[1];
    add(
      'Sense the scene',
      'The sensor reports the cube and target positions. An offset of 0.39 units affects the depth reading. ' +
        (alt ? 'Open-loop control keeps the offset.' : 'Feedback corrects the offset before the move.'),
      { 'Depth bias': bias, Correction: alt ? 'Off' : 'On', 'Remaining error': error },
      pose(approach, false, start, 0),
    );
    add(
      'Check reachability',
      'Measure the shoulder-to-wrist distance at both delivery waypoints. It must fit within the two links’ combined reach.',
      {
        'Required reach': distance.toFixed(2),
        'Maximum reach': '2.50',
        Plan: possible ? 'Reachable' : 'Out of reach',
      },
      pose(approach, false, start, 1),
    );
    if (possible) {
      add(
        'Close the gripper',
        'Solve the two joint angles for the pickup point. Close both jaws around the cube before lifting.',
        { 'Jaw state': 'Closed', Payload: 'Attached' },
        pose(start, true, start, 2),
      );
      add(
        'Lift vertically',
        'Raise the wrist while keeping the payload centered between the jaws.',
        { Height: lift[1], Payload: 'Attached' },
        pose(lift, true, lift, 3),
      );
      add(
        'Carry the cube',
        'Move along the transfer segment. Inverse kinematics recomputes the joint angles for the gripper position.',
        { X: over[0], Depth: over[2].toFixed(2) },
        pose(over, true, over, 4),
      );
      add(
        'Lower and release',
        'Lower to the plane and open the gripper. The cube stays at the last commanded location.',
        { 'Jaw state': 'Open', 'Placement error': error.toFixed(2) },
        pose(drop, false, drop, 5),
      );
      add(
        'Verify placement',
        'Compare the measured location with the goal. An error of at most 0.10 units counts as success.',
        { Tolerance: '0.10', Error: error.toFixed(2), Result: error <= 0.1 ? 'On target' : 'Missed target' },
        pose(over, false, drop, 6),
      );
    } else
      add(
        'Reject the move',
        'The horizontal reach and lift height exceed the available link lengths. The arm stays at the approach point.',
        { Result: 'No movement', Payload: 'Unchanged' },
        pose(approach, false, start, 7),
      );
    return lesson(
      'Pick and place',
      'Kinematic simulation',
      'What changes when the robot trusts an imperfect sensor?',
      'This simulated controller converts a task into positions and joint angles. It assumes known geometry, a fixed sensor bias and an ideal grasp. It has no hardware connection or collision planner.',
      ['Near target', 'Far target'],
      ['Feedback on', 'Feedback off'],
      'Turn feedback off, then check the final error.',
    );
  }
  throw Error('Unknown lesson');
}
if (typeof module !== 'undefined') module.exports = lessonRun;
