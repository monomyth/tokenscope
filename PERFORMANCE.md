# TokenScope performance

These are local before-and-after measurements of the two TokenScope builds on the same Apple M2 Max. The Qwen Atlas website was not benchmarked. The tests used offline headless Chromium 149 through Playwright with ANGLE Metal, a 1440 × 900 viewport and a device scale factor of 1.

| Measurement | Previous Canvas viewer | Three.js viewer |
| --- | ---: | ---: |
| Orbit during simulated dragging | 53.8 fps | 119.9 fps |
| 95th percentile interval between orbit frames | 20.4 ms | 9.2 ms |
| 128-token forward pass | 77.0 ms | 44.3 ms |
| 40 individual head interventions over 32 tokens, serial | 284.9 ms | 117.5 ms |
| Stage selection, synchronous UI work | 1.1 ms | 0.3 ms |

The orbit test measures animation-frame cadence over 90 pointer moves after 14 warmup frames. It does not measure display scanout. The other rows use medians after two warmups. The forward pass has seven samples, the intervention sweep has three, and stage selection has 41. Stage selection excludes painting. Timing varies with load, display configuration, and graphics backend. The results represent this test run.

The intervention sweep requests final logits from both versions, excluding worker startup and parallelism. The older path retains complete intermediate traces. The new scan keeps only the state required for the final logits, reuses unaffected layers and skips unnecessary projections. In the interface, up to four workers run those independent computations in parallel. The inspector still computes the entire selected intervention so every intermediate activation is available.

The renderer batches the overview into five draw calls and performs camera transforms, wire curves and animation in shaders. It keeps the GPU buffers between stage selections. Three.js is bundled locally. The benchmarked standalone build was 2.26 MB, including the model, engine, 3D renderer, fallback and systems lessons. These measurements cover the browser-only TinyStories viewer, before the optional local Granite host and comparison tools were added.

## Repeat the measurements

With an existing Playwright installation and Chromium, run the commands from the project directory. Set `PLAYWRIGHT_PATH` to the Playwright module directory if it is outside the project. Supply a previous standalone build as a path argument to run the same benchmark on that version. Omit `ANGLE=metal` to use the browser's default graphics backend.

```sh
ANGLE=metal node tests/bench.cjs index.html
ANGLE=metal node tests/browser.cjs
node --test tests/*.test.cjs
```

The numerical suite checks all 40 individual interventions against unoptimized full reruns, checks reference logits, and verifies the greedy story opening. The browser suite covers offline loading, camera controls, WebGL picking, zoom transitions, head muting, weight exploration, branching, CSV, the eight lessons, phone and desktop widths, and the Canvas fallback.
