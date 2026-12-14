# TokenScope

**[Run Granite in your browser](https://monomyth.github.io/tokenscope/#systems/agents/layers)** · **[Compare two runs](https://monomyth.github.io/tokenscope/#systems/agents/compare)** · [TinyStories demo](https://monomyth.github.io/tokenscope/) · [Native Mac setup](#run-granite-locally)

Explore a real transformer in 3D. Trace a token, inspect its attention, or turn off a head, layer or neuron and see whether the model changes its next decision.

## Granite on GitHub Pages

No installation, account, API key or local server is required. The page runs the model on your device. Choose **Granite**, then **Load Granite**. The first download is **2.1 GB** from [IBM’s Granite 4.1 3B GGUF repository](https://huggingface.co/ibm-granite/granite-4.1-3b-GGUF). Allow several GB of free memory. For a lightweight introduction, [TinyStories](https://monomyth.github.io/tokenscope/) runs immediately without that download.

1. **[Open Compare](https://monomyth.github.io/tokenscope/#systems/agents/compare)** and leave layer 31 disabled in B. Confirm **Download 2.1 GB & run pair**. The viewer runs two fresh passes using the same task, budget and starting inventory.
2. Look for the first changed tool call. Compare the text with the inventory state. In testing, B reported that the parcel was verified even though it skipped the inspection tool.
3. Choose **First split** to inspect both 3D networks at the first changed token. Orbit either side, open a layer and select a head. **Restore all** clears the preset. Choose a different head or neuron and run again.
4. **[Open Layers](https://monomyth.github.io/tokenscope/#systems/agents/layers)** for a single run. Each generation step captures 40 layers with 40 attention heads, 2,560 output coordinates and 8,192 gated values per layer. Scrub a token or export a layer CSV.

The browser uses WebGPU when available. A slower WebAssembly SIMD CPU backend is included. On the test Mac the CPU took about a second per generated token. Long tasks can take several minutes. Use a recent desktop browser with WebGL2 for 3D. Low-memory devices may be unable to load the model.

The page requests weights only after confirmation. It checks each 16 MiB part against the pinned checkpoint and caches verified parts when storage permits. To release memory, click the compute badge above the task and choose **Unload model**. The same menu lets you clear cached parts. You may also choose an existing matching Q4_K_M file. Prompts, activations, generated code and inventory state stay in the browser. The page serves code from GitHub Pages and fetches weights directly from Hugging Face.

**Browser limits.** The worker supports 1,536 context tokens and a 512 MiB rolling buffer for full activation frames. Layer summaries stay in the run timeline after raw frames expire. The browser’s Retrieval tab uses word overlap. The native host additionally supports Nomic embeddings and LLaVA image analysis. Browser and native floating-point operations can yield different tokens. Both run real inference and use the same Granite checkpoint.

### Develop the static viewer

Run `node build.mjs` and `node scripts/preview.cjs`, then open [the static preview](http://127.0.0.1:4781/tokenscope/). Serve the generated page alongside the `web/` directory. The worker, WebGPU shaders and CPU module are separate files, so opening the HTML directly from disk uses the standalone TinyStories mode.

- The checked-in CPU module builds from `web/matmul.c` with `CC=clang scripts/wasm.sh` using a Clang distribution with WebAssembly support. No runtime compiler is needed.
- `node tests/pages.cjs` checks the hosted interface and opt-in boundary. With Playwright available, set `GRANITE_GGUF` to a matching file or set `TEST_DOWNLOAD=1` to exercise the full public download and comparison. Set `PAGES_URL` to the deployed URL for production checks. Set `PLAYWRIGHT_PATH` if Playwright is outside the project.
- The [pinned model](https://huggingface.co/ibm-granite/granite-4.1-3b-GGUF/blob/ab4701481089b58a082ef63cc1cee738887293ff/granite-4.1-3b-Q4_K_M.gguf) has SHA-256 `662b0626cd58f443baea23559b469df6576a81d349649c59413b36a9fb32eb29`. The repository contains the chunk checksums and no Granite weights or recorded run archives.

[![Explore a TinyStories forward pass in 3D](preview.png)](https://monomyth.github.io/tokenscope/)

**Start small.** Leave the TinyStories prompt at “One day, Lily saw her” and open **Experiments**. Mute layer 1, head 4. The leading prediction changes from “mom” to “friend”. [See how the experiment works](#a-first-experiment). [Download the standalone HTML](https://raw.githubusercontent.com/monomyth/tokenscope/main/index.html) for offline use.

## Run Granite locally

The native host is optional. On an Apple silicon Mac it uses a private llama.cpp Metal build with an 8,192-token context, larger frame cache and additional local models. The following setup and localhost links apply to the native version.


### First-time setup

The local host requires Ollama, Rust and Cargo, Git, Python 3, CMake, Ninja, and the Apple C++ and Metal toolchain. The HTML is already built. Node.js is only needed for rebuilding the viewer or running the JavaScript tests.

```sh
git clone https://github.com/monomyth/tokenscope.git
cd tokenscope
cargo fetch --manifest-path live/Cargo.toml --locked
mkdir -p live/target
git clone --no-checkout https://github.com/ggml-org/llama.cpp.git live/target/llama-source
export LLAMA_CPP_SOURCE="$PWD/live/target/llama-source"
```

With Ollama running, download the Granite checkpoint if you do not already have it. The retrieval and vision tabs also need their respective models.

```sh
ollama pull granite4.1:3b
# Optional for Retrieval
ollama pull nomic-embed-text
# Optional for Vision
ollama pull benzie/llava-phi-3
```

From the same terminal, launch TokenScope.

```sh
./Start\ TokenScope.command
```

The first launch builds the native worker. If you already have a llama.cpp checkout with the pinned commit, set `LLAMA_CPP_SOURCE` to that directory instead of cloning another copy. The default path is `~/github/llama.cpp`.

Open [Live Systems](http://127.0.0.1:4371/#systems/agents) and press **Run**. Leave the terminal open while using the viewer. Control-C stops the server and its private Ollama child. Subsequent launches can use [Start TokenScope.command](Start%20TokenScope.command). The localhost links below work while the server is running.

The Rust host listens on `127.0.0.1:4371` and starts or reuses a loopback Ollama process at `127.0.0.1:11673`. Model files stay in Ollama’s local storage. The launcher uses the locked Cargo dependencies offline.

![Granite choosing tools to fulfill a four-kit order](live-systems.png)

### Compare two Granite runs

[Open Compare](http://127.0.0.1:4371/#systems/agents/compare) and press **Run pair**. On Agents, the starting example disables layer 31 in B. **Restore all** removes that preset so you can choose your own switches. Other Granite topics start with no edits. You can also enter Compare from a live **Layers** inspection using **Disable … & compare**. Clicking the SwiGLU activation grid opens a comparison with that neuron selected.

![Baseline and edited Granite agent runs with linked 3D cameras](granite-compare.png)

A is always the original model. B uses your current disabled list. Both are real runs executed one after the other on the same local Metal worker with greedy decoding. They start with identical tasks, tools and budgets and separate inventory and KV state. The model receives the same original instructions and never sees your list of edits. The switches affect the prompt and every generation step in every Granite call, including tool requests. The checkpoint on disk stays intact.

| Component | What the switch changes |
| --- | --- |
| Decoder layer 1–40 | Both the attention and gated feed-forward updates are zeroed. The residual passes straight through. A muted layer takes precedence over any switches within it. Restore it to edit individual components. |
| Head 1–40 within a layer | All 64 values for that query head are zeroed before the attention output projection. Its attention distribution is measured before masking. Other heads sharing the same keys and values remain active. |
| SwiGLU neuron 0–8191 within a layer | The selected gated activation is zeroed before the down projection. Enter a zero-based coordinate, select the strongest baseline unit with **Select peak**, or pick a cell in the baseline heatmap. Use the neuron button to toggle it. |

- The editor changes a draft. **Run pair** applies it. A pending notice tells you when displayed measurements still belong to the previous settings. A pair with no switches is a useful control.
- Drag or zoom either 3D panel to move both. **Decisions** shows the two tool paths, actual host inventory and the model’s words. Use the expand button for the full answer and per-call tool arguments, results and errors. A tool difference includes a changed invocation number, tool name, arguments, status or returned data.
- **First split** jumps to the first changed emitted token ID or unequal sequence length. **Peak shift** finds the biggest change in the probability of the same chosen token with the same input prefix. The difference is B minus A in percentage points. Generated tokens are aligned by model call and position. Once prefixes diverge, later differences can also reflect different inputs. Missing tokens stay blank.
- **Layers**, **Inside layer**, **Head** and **Neurons** show both runs at the selected step. Paired values share a visual scale. The neuron view shows the selected group of 64 consecutive SwiGLU coordinates. The 40 bars measure how much the 128 groups of output RMS magnitudes differ at each layer. Click one to drill in. The detailed output difference is the RMS of the coordinate-wise residual difference. The full-layer activation data uses the existing FP16 cache.
- **Save pair** downloads both event traces, the task, the actual applied switches and activation summaries. Layer and head numbers in that JSON are zero-based. The raw frame cache stays local.

For the four-kit prompt with two in stock, the baseline called stock, restock, pack and inspect_parcel. With layer 31 disabled, the measured run packed four kits and claimed verification without calling inspect_parcel. With layer 27 disabled, it restocked four kits instead of two. These outcomes are specific to this model, prompt and starting state.

<details>
<summary>Two finer-grained results on the same four-kit task</summary>

**Head 4 of layer 31.** Select Restore all, pick layer 31, then toggle head 4. This changed the final wording while keeping the four calls and their arguments intact. Notice that the attention weights can still be nonzero on the right. The switch removes the head output before the projection.

![One head muted in run B](granite-compare-head.png)

**Neuron 1946 of layer 31.** Restore all, enter 1946 and disable that unit. Select Neurons and look at the first token of call 4. In this run the unit fell from 5.961 to zero. The probability of the tool-call marker dropped from 99.1% to 94.1%. Both runs still chose the marker and produced the same final text.

![One gated neuron muted with the other 63 coordinates in the same group visible](granite-compare-neuron.png)

</details>

Test the native operations with `python3 -B tests/ablate.py`. Run `ANGLE=metal node tests/compare.cjs` with the live server and Playwright to check paired execution and visualization. The graph edits in `live/granite/masks.hpp` apply only to the private llama.cpp build. No model is retrained.

### Zoom inside Granite

[Open the live Layers view](http://127.0.0.1:4371/#systems/agents/layers) and press **Run**. The first run can take longer while Metal prepares the local decoder. **Events** also supports clicking a model stack, clicking a model turn in the log or zooming in over a stack with the wheel. Each of those actions opens that specific call.

![Granite’s measured layers and head inspector](granite-layers.png)

- **Layers** shows a sheet for each of the 40 decoder blocks. The top 128 tiles summarize output magnitude in groups of 20 coordinates, or groups of 64 when viewing the gated feed-forward activation. Brightness scales relative to that vector’s root mean square (RMS). The lower five rows show the maximum attention weight for each of the 40 heads.
- **Expand layer** opens the individual head outputs, the 8,192-value SwiGLU activation and the 2,560-value updated residual. The eight columns each represent a shared key/value group of five query heads. Click a head to see its eight strongest attention links and 64 signed output coordinates. Mint values are positive and violet values negative. Bar heights scale to the largest absolute coordinate for the head.
- **Inspector** shows the full causal attention row for the chosen head, with a square-root scale to make weak weights visible. Hover over the strip or the signed activation grid for values. Coordinates and context positions start at zero. Layers and head labels start at one.
- **Call** selects a particular invocation. A token chip selects the exact decode step. The left and right arrows step between emissions. The up and down arrows change layers. Escape or zooming out returns one level at a time. Scrubbing detaches from live output while capture continues. Use **Jump to live** to catch up.

![One attention head’s inputs and its signed output](granite-head.png)

The input at position *p* generates the prediction for *p + 1*. For the first generated piece that input is the last prompt token. Following frames use the preceding generated piece. The context includes chat-template delimiters, instructions, tool descriptions and results. The decoder captures every emitted token, including tool-call syntax. It does not save intermediate prefill rows or an extra frame for a terminal stop marker.

**Capture and retention.** Each frame comes directly from the forward pass that produced its logits. The worker checks the attention sums and residual additions before transmission. The drilldown data is rounded to half precision. **Layer CSV** exports a full selected layer. **Save trace** includes the per-token summaries, not the entire raw tensor cache. The host retains up to 1.5 GiB of recent full frames in RAM shared across runs. Old raw frames can expire, while the overview and per-head summaries remain in the browser. No raw frame files are written. Capture incurs additional latency, and a background browser tab can skip paints. Only Granite is instrumented. The separate LLaVA vision and Nomic embedding passes have no Granite layers.

### Native decoder

The local Rust host runs the same Granite 4.1 3B GGUF stored by Ollama through a project-local llama.cpp Metal worker. It uses greedy decoding and an 8,192-token window. The worker reserves the one-token graph before decoding, disables fused flash attention to retain the softmax rows and pins output buffers before allocation. It can reuse identical prompt prefixes between calls in the same run. It clears the sequence on a new run. A worker can remain warm while the Rust server runs.

The launcher builds the native worker if missing. To rebuild manually, run `live/granite/build.sh`. It uses Git, Python 3, CMake, Ninja and Apple’s C++ toolchain. It reads a [pinned llama.cpp revision](https://github.com/ggml-org/llama.cpp/tree/e4b9af007beae34abba094cefd187658e89bbac8) from the existing checkout in `~/github/llama.cpp`, or the directory supplied in `LLAMA_CPP_SOURCE`. Only a private copy under `live/target/granite` is instrumented. Neither the external source tree nor the checkpoint is modified. See the [llama.cpp license](live/granite/LICENSE-llama.cpp) and [JSON library license](live/granite/LICENSE-jsonhpp).

Run `python3 tests/granite.py` to compare instrumented and uninstrumented inference and check attention rows. With the live server running, `ANGLE=metal node tests/granite-live.cjs` checks real-time updates, per-token context alignment, summary agreement with retrieved tensors, layer and head navigation, CSV and mobile layout. The test needs the same Playwright setup as the rest of the browser tests.

### Read a real run

1. Open **Agents** with two kits in stock and the five-call limit. The model can read stock, restock, pack and inspect a parcel. Change stock to eight or reduce the call limit, then run again. Compare the model’s claim with **Host inventory**. A completed response can leave the task unfinished.
2. Click a blue or violet stack to revisit a model invocation. Each gold block corresponds to a tool proposal. Check the run log for the actual arguments, result or rejection. The stack shapes are schematic. The graph is built from observed model and host events.
3. Select **Tokens** to see the emitted piece and up to four candidate log probabilities converted to percentages. The chart uses the decoder’s token probabilities. They describe the model’s choice of text. They do not verify its claims. The dots around each turn encode up to 124 recent pieces. Warmer dots indicate lower probability.
4. Drag the timeline, use the arrow keys or replay at 0.1× to inspect fast output. Scrubbing during a run keeps inference going. **Jump to live** catches up. **Stop** aborts the active stream. Leaving the topic also stops the active run.
5. **Save trace** exports a JSON event log with timestamps, prompts, model text, candidate probabilities, tool proposals, results and usage. It omits the image itself. Treat the download as private if the prompt or output is sensitive. The page keeps each topic’s most recent run in memory until reload.

| Live topic | What actually runs |
| --- | --- |
| [Reasoning](http://127.0.0.1:4371/#systems/reasoning) | Granite generates an answer and concise justification. A separate request gets the original question without the draft and can call a calculator. This shows visible evidence and actions. Internal reasoning is unavailable. |
| [Agents](http://127.0.0.1:4371/#systems/agents) | Granite chooses native tool calls against a new in-memory inventory for each run. No real orders are placed. The inventory summary comes from host state. |
| [Coding](http://127.0.0.1:4371/#systems/coding) | The model writes code. The kit-price tool evaluates the expression Granite submits at five input values using a bounded Rust arithmetic interpreter. The displayed final program is not executed and may differ from the tested expression. |
| [Tool use](http://127.0.0.1:4371/#systems/tools) | Granite can call a quote calculator and an arithmetic evaluator. The host validates arguments, executes allowed functions and sends their results back to the model. |
| [Robotics](http://127.0.0.1:4371/#systems/robotics) | Granite selects coordinates for a two-link inverse-kinematics calculation and interprets reach and angles. This has no robot connection. |
| [Retrieval](http://127.0.0.1:4371/#systems/retrieval) | Nomic embeds a model-selected query and four sample policies. The host ranks passages using cosine similarity and sends the top two back to Granite. |
| [Vision](http://127.0.0.1:4371/#systems/vision) | Choose an image. The browser scales it to at most 896 pixels on its long side and sends a JPEG to local LLaVA Phi-3. |
| [Training](http://127.0.0.1:4371/#systems/training) | Granite selects training settings. A Rust function fits a one-parameter linear model to three samples and returns its measured loss history. Granite’s weights are unchanged. |

**Limits.** The local model can make incorrect statements, skip a tool or send the wrong expression to the calculator. In a train-distance example it missed a time conversion and gave conflicting numbers. Inspect the actual expression and units. A tool can compute its arguments correctly without solving the original problem. The runtime currently accepts one active run, prompts up to 2,400 characters, 1–7 tool calls and an 8,192-token context. It stops after 210 seconds at most.

The live host uses the installed weights for `granite4.1:3b`, `nomic-embed-text:latest` and `benzie/llava-phi-3:latest`. Calls stay on the local machine. No model-selected shell commands, arbitrary programs or remote URLs are executed.

### Run or test the host from a terminal

```sh
live/granite/build.sh
cargo test --manifest-path live/Cargo.toml --locked --offline
cargo run --manifest-path live/Cargo.toml --locked --offline
```

With the host running, `ANGLE=metal node tests/live.cjs` runs the live browser suite using local model inference. It needs Playwright and its Chromium browser. Set `PLAYWRIGHT_PATH` to the Playwright module directory if necessary. The suite checks observed model behavior with the installed weights. Changing the model version or prompt may change the chosen actions.

## Standalone TinyStories viewer

Open [index.html](index.html) directly to use TinyStories and the earlier algorithm lessons without the server. This file includes the small model, tokenizer, renderer and fonts. Its **Systems** page labels its offline examples and links to the live host. The GitHub Pages version adds browser-based Granite through the separate web worker.

## Explore the 3D scene

Use **Follow** and press Space to travel through the network. You can move the camera at any point. Click a decoder or zoom in over it to open the individual operations. Press Escape or zoom out to return.

- **Flow** shows the eight head outputs, gated features and updated vector at each layer. Badges show which token would lead if the final readout were applied at that stage. The early readouts are diagnostic probes.
- **Heads** shows the attention each head assigns to available tokens, including the current token. Pick H1 through H8 to highlight its inputs. For a long prompt, this view shows the selected head’s eight highest-weight positions. The Attention tab provides the full list.
- **Weights** displays all seven learned projection matrices of the chosen decoder. Positive entries are mint and negative entries are violet. Hover to read a weight. Select a row to see how the model multiplies and sums the inputs.

The views use Three.js r184 and WebGL2. The Flow scene batches the network into five draw calls. Moving fibers are a visual guide. In Heads, line widths encode attention before muting. A muted head supplies zeros to the output. Without WebGL2 the app falls back to a simplified Canvas overview and a schematic arm.

## Offline reference lessons

Select **Lessons** on GitHub Pages or **Systems** in the standalone file, pick a lesson and step through it with the arrow keys. To compare outcomes, go to the last step and change a setting. The examples below run independently of TinyStories. Each has its own algorithm and state. No external model, code runner, network service or robot is contacted.

| Lesson | Experiment |
| --- | --- |
| [Reasoning](index.html#systems/reasoning) | Close the bridge and follow Dijkstra’s search as the cheapest route changes from 5 to 8. |
| [Agents](index.html#systems/agents) | Give the rule-based controller two calls. See why a packed order can still be unverified. |
| [Coding](index.html#systems/coding) | Skip the test at 10 kits. The original function passes the remaining tests despite its boundary bug. |
| [Tool use](index.html#systems/tools) | Edit a JSON call to the local quote calculator. A string in a numeric field prevents execution. |
| [Robotics](index.html#systems/robotics) | Orbit the arm. Compare placement with feedback on and off, then move the target out of reach. |
| [Retrieval](index.html#systems/retrieval) | Search four sample policies. Inspect the lexical match scores or try a question that has no match. |
| [Vision](index.html#systems/vision) | Slide a 3 × 3 Sobel filter over pixels. Change the edge orientation and compare the response. |
| [Training](index.html#systems/training) | Watch a single weight fit a line, then increase the learning rate until the loss grows. |

![The simulated arm lifting a kit in the Robotics lesson](robotics.png)

## A first experiment

1. Start with **One day, Lily saw her** at temperature 1. The model assigns **38.6%** to “mom” and **27.2%** to “friend”.
2. Open **Trace**. The readout applied after layer 4 ranks “mom” sixth. After layer 5 it ranks first. Only the last row is the actual prediction. The earlier rows are probes that apply the final normalization and output table to intermediate states.
3. Select **Attention** to see how a single head mixes information from the available tokens. Pick a different layer and head to compare.
4. In **Experiments**, select **Layer 1, H4**. The head’s eight outputs are zeroed at every position before the attention output projection. The model now favors “friend” at **33.4%** over “mom” at **26.1%**. The intervention measures a change for this prompt. It does not assign a universal function to that head.
5. Restore all heads and click an alternative prediction to continue the story, or use the pencil to write a different beginning.

## Reading the model

- Press Space to play or pause. Use the arrow keys to step. Shift with an arrow moves between tokens. Play uses the highest scoring continuation. Temperature changes probabilities while preserving the order of scores.
- Drag to orbit, Shift-drag to pan, and scroll or pinch to zoom. Click a layer to open its operations. Escape goes back, R resets the camera, and ? lists shortcuts.
- Large tiles represent measured activations. Brightness is scaled per sheet. The paths and moving lights illustrate flow. The signed chart, attention map, numerical tables and exported CSV use the live computation.
- Token chips hide leading spaces. Hover to reveal them. Individual pieces can be fragments of words. BOS is the start marker. The context limit is 512 tokens including BOS.
- **Experiments** tests each head individually against the original prompt prefix. The inspector recomputes all selected changes together. Long prefixes take longer to test. Up to four browser workers run the individual interventions in the background. A sequential fallback is available if workers are blocked.
- This is a small English story model. Repetition and incomplete words are common. The standalone viewer embeds only TinyStories 260K.

## Build and verify

The standalone HTML is ready to use. To rebuild from the sources, use a recent Node.js version. No build dependencies are required.

```sh
node build.mjs
node --test tests/*.test.cjs
```

If Playwright and its Chromium browser are already available, run `node tests/browser.cjs`. Set `PLAYWRIGHT_PATH` to an existing Playwright module directory if it is outside the project. This optional test opens the built file with networking disabled. It exercises both WebGL2 and the Canvas fallback. See [performance measurements](PERFORMANCE.md) for the benchmark and method.

The builder verifies both model files against their SHA-256 hashes. The inference implementation in `src/engine.js` uses a 64-value residual stream, 5 layers, 8 query heads, 4 key/value heads, 172 gated features and a tied 512-token embedding table. It has 260,032 learned parameters. The stored rotary frequency cache is excluded from that count.

## Sources and credits

- [TinyStories 260K weights and tokenizer](https://huggingface.co/karpathy/tinyllamas/tree/0bd21da7698eaf29a0d7de3992de8a46ef624add/stories260K) by Andrej Karpathy, [MIT license](model/LICENSE).
- [llama2.c](https://github.com/karpathy/llama2.c) provides the reference architecture and file format.
- The 3D walkthrough was inspired by [Sasha Saw’s Neural Atlas](https://github.com/SashaSaw/qwen-atlas).
- [Three.js r184](https://github.com/mrdoob/three.js/tree/r184), [MIT license](vendor/three-LICENSE.txt). The browser bundle is in `vendor/three.min.js`. Its export list and optional bundling command are in `vendor/entry.js`.
- Geist and Geist Mono use the [SIL Open Font License](fonts/geist-OFL.txt). The original license notices are embedded in the model information dialog.
