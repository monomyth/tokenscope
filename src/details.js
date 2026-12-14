function dialog(title, body, wide = false) {
  stop();
  modal.className = wide ? 'wide' : '';
  modal.innerHTML =
    '<div class="dialog-title"><h2 id="dialog-title">' +
    title +
    '</h2>' +
    button('close', 'x', 'Close dialog', '', 'ghost') +
    '</div><div class="dialog-body">' +
    body +
    '</div>';
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function editPrompt() {
  dialog(
    'Edit prompt',
    '<p>A short story opening works best. All processing stays on this device.</p>' +
      '<form id="new-prompt"><textarea id="entry" aria-label="Story prompt" rows="4" maxlength="4000" spellcheck="false">' +
      esc(model.decode(s.tokens)) +
      '</textarea>' +
      '<div class="row"><span id="count" class="micro"></span><button class="primary" type="submit">Run prompt ' +
      icon('arrow', 16) +
      '</button></div></form>',
  );
  const input = $('#entry');
  input.oninput = () => {
    const n = model.encode(input.value).length;
    $('#count').textContent = n + ' / 512 tokens including BOS';
    $('#count').classList.toggle('loss', n > 512);
    modal.querySelector('[type=submit]').disabled = n > 512;
  };
  input.oninput();
  input.focus();
  input.select();
  $('#new-prompt').onsubmit = (e) => {
    e.preventDefault();
    if (loadPrompt(input.value)) {
      s.branch = null;
      modal.close();
      syncView();
      render();
    }
  };
}
function showExamples() {
  dialog(
    'Story starters',
    '<p>Try a short prompt or write your own. Each one runs through the full model.</p><div class="choices">' +
      examples
        .map(
          (t, i) =>
            '<button data-do="example" data-value="' + i + '">' + esc(t) + icon('arrow', 17) + '</button>',
        )
        .join('') +
      '</div><button class="outline" data-do="edit">' +
      icon('edit', 15) +
      'Custom prompt</button>',
  );
}
function temperature() {
  dialog(
    'Temperature',
    '<p>Lower values concentrate probability on the strongest candidates. Higher values spread it across more tokens. The highest score stays on top.</p>' +
      '<div class="slider"><input type="range" id="temperature" min=".1" max="2" step=".1" aria-label="Temperature" value="' +
      s.temperature +
      '"><code id="temp-val"></code></div>' +
      '<div id="distribution"></div><p>Play always follows the top token. Click a different prediction in the inspector to choose it instead.</p>' +
      '<div class="row"><button class="plain" data-do="reset-temp">Reset to 1.0</button><button class="primary" data-do="close">Done</button></div>',
  );
  $('#temperature').oninput = () => {
    s.temperature = Number($('#temperature').value);
    render();
    $('#temp-val').textContent = s.temperature.toFixed(1);
    $('#distribution').innerHTML = s.best
      .slice(0, 4)
      .map(
        (i) =>
          '<div class="row"><code>' +
          word(i) +
          '</code><span class="bar"><i style="width:' +
          s.probs[i] * 100 +
          '%"></i></span><code>' +
          pct(s.probs[i]) +
          '</code></div>',
      )
      .join('');
  };
  $('#temperature').oninput();
}
function about() {
  const groups = [
    ['Embedding and tied output table', 32768, '512 × 64'],
    ['Attention projections', 61440, '5 × (64 + 32 + 32 + 64) × 64'],
    ['Feed-forward projections', 165120, '5 × 3 × 172 × 64'],
    ['Normalization gains', 704, '11 × 64'],
  ];
  dialog(
    'TinyStories 260K',
    '<p>This small Llama 2–style transformer learned from short English stories. Its five layers let you follow a prediction from start to finish. It often repeats itself and splits words into pieces.</p>' +
      '<h3>260,032 learned numbers</h3><div class="param-bar">' +
      groups
        .map(
          ([n, v], i) =>
            '<i style="background:' +
            colors[i * 2] +
            ';width:' +
            (v / model.params) * 100 +
            '%" title="' +
            n +
            '"></i>',
        )
        .join('') +
      '</div>' +
      '<div class="params">' +
      groups
        .map(
          ([n, v, f], i) =>
            '<div><div class="row"><strong style="color:' +
            colors[i * 2] +
            '">' +
            n +
            '</strong><code>' +
            v.toLocaleString('en-US') +
            '</code></div><code class="micro">' +
            f +
            '</code></div>',
        )
        .join('') +
      '</div>' +
      '<h3>From here to Qwen</h3><p>Both models turn tokens into vectors, update them with context, then predict another token. Here, the same feed-forward network runs for every token in a given layer. The 40-layer <a href="https://sashasaw.github.io/qwen-atlas/" target="_blank" rel="noopener">Qwen atlas</a> adds recurrent memory and routing to specialized networks called experts.</p>' +
      '<h3>Data and credits</h3><p>Real-time inference using the original float32 <a href="https://huggingface.co/karpathy/tinyllamas/tree/main/stories260K" target="_blank" rel="noopener">stories260K weights and tokenizer</a> by Andrej Karpathy. The implementation follows <a href="https://github.com/karpathy/llama2.c" target="_blank" rel="noopener">llama2.c</a>. The 3D walkthrough was inspired by <a href="https://github.com/SashaSaw/qwen-atlas" target="_blank" rel="noopener">Sasha Saw’s Neural Atlas</a>.</p>' +
      '<details><summary>Model, Three.js and typeface licenses</summary><pre>' +
      esc($('#licenses').content.textContent) +
      '</pre></details>',
  );
}
function guide() {
  dialog(
    'Field guide',
    '<h3>Follow one token</h3><p>Start with “One day, Lily saw her”. The goal is to predict the piece that follows “her”. A token can be a word, part of a word, a space (␣), or punctuation.</p>' +
      '<div class="lesson"><b>1</b><div><h3>Look up the token</h3><p>“her” is token 311, including a leading space. Its row in the embedding table supplies 64 numbers. Select any earlier chip to rewind the context.</p></div></div>' +
      '<div class="lesson"><b>2</b><div><h3>Mix in the story</h3><p>In each layer, eight attention heads draw information from the prefix. A second network refines the result. Both updates get added to the running vector. Click a layer or zoom in over it to see its operations. Zoom out or press Esc to return.</p></div></div>' +
      '<div class="lesson"><b>3</b><div><h3>Choose what comes next</h3><p>The last vector is rescaled and compared to 512 possible tokens. The top two here are “mom” and “friend”. Open Trace to follow a candidate’s rank across layers, or click a prediction to continue along that path.</p></div></div>' +
      '<div class="lesson"><b>4</b><div><h3>Change the outcome</h3><p>Mute head 4 of layer 1. With that contribution gone, “friend” overtakes “mom”. The experiment shows an effect for this specific prompt. A high attention weight alone cannot tell you the effect.</p></div></div>' +
      '<div class="row"><button class="outline" data-do="demo" data-value="0">' +
      icon('play', 14) +
      'Play example</button><button class="primary" data-do="demo" data-value="1">Try the change ' +
      icon('arrow', 16) +
      '</button></div>' +
      '<h3>How to read the picture</h3><p>In Flow, each block has eight strips for attention outputs, a field of 172 points for gated features, and a grid of 64 updated values. The gold grid shows the final normalized vector. Brightness scales locally. Connecting fibers and pulses illustrate movement. The chart shows sign and size.</p><p>The badges above the layers show the top candidate if you applied the readout early. Click one to trace the ranks. Only the last layer gives the actual prediction. Turn on Follow to move the camera with each stage.</p><p>In Heads, choose a head to see the share of attention it gives each token before muting. Line width reflects weight. In Weights, select a projection to inspect the arithmetic for one row. The 3D views require WebGL2. A simpler overview appears when unavailable.</p><h3>Go beyond generation</h3><p>Under Systems, explore eight separate examples of how an AI application can use search, tools, code and feedback. They run locally and independently of TinyStories.</p>' +
      '<p>Play visits all seven stages, appends the top prediction, then starts again. Inside a layer it stops at the layer output. Playback speed is for reading. The inspector always shows the completed prediction.</p>' +
      '<details><summary>Terms and symbols</summary><p><b>BOS</b> is the start marker at position 0. The tokenizer adds one space to the start of the prompt. Chips omit leading spaces for readability. Hover to see them.</p><p><b>Vector</b> means an ordered list of numbers. A matrix is a table of numbers. Multiplying a row by a vector means pairing values and summing their products.</p><p><b>Attention</b> compares a query from this token with keys from each available position. The resulting weights mix their values. Each pair of heads shares one set of keys and values.</p><p><b>RMSNorm</b> adjusts the scale of a vector. <b>RoPE</b> rotates query and key pairs to encode position. <b>SwiGLU</b> uses one branch of a neural network to regulate another.</p><p><b>Softmax</b> converts raw scores (logits) to positive probabilities that sum to one. <b>Temperature</b> divides the scores before this conversion.</p></details>',
  );
}
function shortcuts() {
  const rows = [
    ['Play or pause', 'Space'],
    ['Step backward or forward', '←  →'],
    ['Select previous or next token', 'Shift + ←  →'],
    ['Go to first or last step', 'Home / End'],
    ['Open selected stage', 'Enter'],
    ['Edit prompt', 'E'],
    ['Toggle labels', 'L'],
    ['Reset camera', 'R'],
    ['Zoom', '−  +'],
    ['Focus on model', 'F'],
    ['Close / return', 'Esc'],
    ['Show shortcuts', '?'],
  ];
  dialog(
    'Keyboard shortcuts',
    '<div class="shortcuts">' +
      rows.map(([a, b]) => '<div class="row">' + a + '<kbd>' + b + '</kbd></div>').join('') +
      '</div><p>Drag to orbit. Shift-drag or right-drag to pan. Use the wheel or pinch to zoom.</p>',
  );
}

function vectorDialog(coord = s.coords) {
  const vs = stageVectors(),
    v = currentVector(),
    names = s.open ? ops : stages;
  s.coords = Math.min(coord, v.length - 1);
  const max = Math.max(...v.map(Math.abs)) || 1;
  dialog(
    stageName() + ' · “' + word(token()) + '”',
    '<p>Each square represents one number. Pick one to see its value. Mint is positive and purple is negative.</p>' +
      '<div class="vector-detail"><div class="cells ' +
      (v.length > 64 ? 'many' : '') +
      '">' +
      Array.from(
        v,
        (x, i) =>
          '<button data-do="coord" data-value="' +
          i +
          '" aria-pressed="' +
          (i === s.coords) +
          '" style="background:rgba(' +
          (x >= 0 ? '96,237,199' : '173,145,255') +
          ',' +
          (0.065 + (Math.abs(x) / max) * 0.84) +
          ')" title="[' +
          i +
          '] ' +
          fixed(x) +
          '">' +
          i +
          '</button>',
      ).join('') +
      '</div>' +
      '<div><h3>Coordinate ' +
      s.coords +
      '</h3><code class="big-num">' +
      v[s.coords].toFixed(7) +
      '</code>' +
      '<div class="series">' +
      vs
        .map(
          (vec, i) =>
            '<div class="row ' +
            (stageIndex() === i ? 'gain' : '') +
            '">' +
            names[i] +
            '<code>' +
            (vec[s.coords] === undefined ? '—' : fixed(vec[s.coords])) +
            '</code></div>',
        )
        .join('') +
      '</div></div></div>' +
      '<p class="micro">' +
      (s.open
        ? 'Indices in the different operations can refer to different features. A dash means the index is outside that vector.'
        : 'The embedding and five layer outputs follow the same running vector. Prediction applies a final normalization.') +
      '</p>' +
      '<div class="row"><button class="plain" data-do="csv">' +
      icon('download', 16) +
      'Save CSV</button><button class="outline" data-do="math">See the math ' +
      icon('arrow', 16) +
      '</button></div>',
    true,
  );
}
function exportCsv() {
  const vs = stageVectors(),
    names = s.open ? ops : stages;
  const rows = ['coordinate,' + names.join(',')];
  for (let i = 0; i < Math.max(...vs.map((v) => v.length)); i++)
    rows.push([i, ...vs.map((v) => v[i] ?? '')].join(','));
  const url = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'tinystories-position-' + s.pos + (s.open ? '-layer-' + s.stage : '') + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function projections() {
  const b = block(),
    w = model.blocks[s.layer];
  return [
    [
      'query',
      'Query before rotation',
      w.query,
      b.norm,
      'The layer normalizes its input, then multiplies it by the query matrix. Rotation adds position information afterward.',
    ],
    [
      'key',
      'Key before rotation',
      w.key,
      b.norm,
      'Two query heads use each key head. This projection produces four groups of eight numbers.',
    ],
    [
      'value',
      'Value',
      w.value,
      b.norm,
      'Each group of eight numbers holds information that two heads can draw from.',
    ],
    [
      'out',
      'Attention output',
      w.out,
      b.mix,
      'This row mixes the outputs of the eight heads, before the first residual addition. Muted heads contribute zeros.',
    ],
    [
      'gate',
      'Feed-forward gate',
      w.gate,
      b.ffNorm,
      'The normalized first residual sum goes into a gate. SiLU will transform the result.',
    ],
    [
      'up',
      'Feed-forward expansion',
      w.up,
      b.ffNorm,
      'The second feed-forward projection uses the same input as the gate.',
    ],
    [
      'down',
      'Feed-forward output',
      w.down,
      b.active,
      'The input here is SiLU(gate) × expansion, element by element. This row projects it back to the residual width.',
    ],
    [
      'read',
      'Vocabulary score',
      model.embedding,
      current().final,
      'This dot product compares the final normalized vector to the embedding for a candidate token. Softmax uses all 512 scores.',
    ],
  ];
}
function mathDialog(key, row) {
  if (!key)
    key =
      s.view === 'attention'
        ? 'query'
        : s.stage === 6 || s.stage === 0
          ? 'read'
          : s.open
            ? ['query', 'query', 'out', 'out', 'gate', 'up', 'down'][s.op]
            : 'down';
  const list = projections();
  const [, name, weights, x, explanation] = list.find((o) => o[0] === key);
  const n = weights.length / x.length;
  row = Math.max(0, Math.min(row ?? (key === 'read' ? s.best[0] : key === 'query' ? s.head * 8 : 0), n - 1));
  const products = x.map((v, i) => v * weights[row * x.length + i]);
  let sum = 0;
  const rows = Array.from(products, (_, i) => {
    const weight = weights[row * x.length + i],
      p = weight * x[i];
    sum += p;
    return (
      '<tr><td>' +
      i +
      '</td><td>' +
      fixed(x[i]) +
      '</td><td>' +
      fixed(weight) +
      '</td><td class="' +
      (p >= 0 ? 'gain' : 'loss') +
      '">' +
      fixed(p) +
      '</td><td>' +
      fixed(sum) +
      '</td></tr>'
    );
  }).join('');
  dialog(
    'Inside a matrix multiply',
    '<div class="row math-controls">' +
      select(
        'projection',
        list.map((o) => o.slice(0, 2)),
        key,
        'Projection',
      ) +
      select(
        'matrix-row',
        Array.from({ length: n }, (_, i) => [i, 'Row ' + i + (key === 'read' ? ' · ' + piece(i) : '')]),
        row,
        'Matrix row',
      ) +
      '</div>' +
      '<div class="eyebrow">' +
      (key === 'read' ? 'Readout' : 'Layer ' + (s.layer + 1)) +
      ' · ' +
      n +
      ' × ' +
      x.length +
      '</div><p>' +
      explanation +
      '</p>' +
      '<div class="sum"><span>' +
      esc(name) +
      ' [' +
      row +
      ']</span><code>' +
      Math.fround(sum).toFixed(7) +
      '</code></div>' +
      '<div class="table-wrap product"><table><thead><tr><th>Index</th><th>Input</th><th>Weight</th><th>Product</th><th>Sum so far</th></tr></thead><tbody>' +
      rows +
      '</tbody></table></div>' +
      '<p class="micro">Multiply each input by the weight beside it, then sum all ' +
      x.length +
      ' products. The table rounds for display.</p>',
    true,
  );
}

// A logit lens uses the same final normalization, tied output weights and
// temperature on each residual state. Only the last row is the true output.
function traceCandidate(id = s.best[0]) {
  const t = current();
  const vectors = [t.layers[0].input, ...t.layers.map((l) => l.output)];
  const points = vectors.map((x, i) => {
    const logits = i === 5 ? t.logits : model.classify(x).logits;
    const probs = model.softmax(logits, s.temperature);
    const ranking = sorted(logits);
    return { winner: ranking[0], prob: probs[id], rank: ranking.indexOf(id) + 1 };
  });
  const peak = Math.max(0.00000001, ...points.map((pt) => pt.prob));
  const format = (n) =>
    n > 0 && n < 0.0005 ? (n < 0.000001 ? '&lt;0.0001%' : (100 * n).toFixed(4) + '%') : pct(n);
  const options = s.best.map((n) => [n, piece(n) + ' · ' + n]);
  dialog(
    'Prediction trace',
    '<div class="row"><h3>After “' +
      word(token()) +
      '”</h3>' +
      select('candidate', options, id, 'Candidate token') +
      '</div>' +
      '<p>What if we used the final readout early? This test, called a logit lens, gives each layer’s vector the same treatment as the last one. Only layer 5 gives the model’s actual prediction.</p>' +
      '<div class="trail"><div><span>Stage</span><span>Leader</span><span>Rank of “' +
      word(id) +
      '”</span><span>Chance</span></div>' +
      points
        .map(
          (pt, i) =>
            '<button data-do="jump" data-value="' +
            i +
            '" title="Visit ' +
            stages[i] +
            '"><span>' +
            stages[i] +
            '</span><code>' +
            word(pt.winner) +
            '</code><span class="rank">#' +
            pt.rank +
            '</span><code>' +
            format(pt.prob) +
            '</code>' +
            '<i style="width:' +
            (100 * pt.prob) / peak +
            '%"></i></button>',
        )
        .join('') +
      '</div>' +
      '<p>“' +
      word(id) +
      '” goes from rank ' +
      points[4].rank +
      ' to rank ' +
      points[5].rank +
      ' in the last layer. Select a row to see that stage.</p>' +
      '<p class="micro">Bars scale to the largest chance in this trace. The model reuses its embedding table for scoring, so early layers often favor the input token.</p>',
    true,
  );
}
