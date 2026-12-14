#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
dest="$PWD/../target/granite"
checkout="${LLAMA_CPP_SOURCE:-$HOME/github/llama.cpp}"
ref=e4b9af007beae34abba094cefd187658e89bbac8
src="$dest/llama-$ref"
if [[ ! -f "$src/.prepared" ]]; then
  mkdir -p "$src"
  git -C "$checkout" archive "$ref" | tar -xf - -C "$src"
  # Only modify the private build copy. Pin the named outputs in the graph
  # allocator before the GPU runs. No synchronization between decoder layers.
  python3 - "$src/src/llama-context.cpp" <<'PY'
import sys
from pathlib import Path
file=Path(sys.argv[1])
code=file.read_text()
key="llm_graph_cb llama_context::graph_get_cb() const {"
point="        // - norm may be automatically assigned"
assert code.count(key)==1 and code.count(point)==1
code=code.replace(key,'extern "C" void ts_capture(ggml_tensor *, const char *, int);\n'+key)
code=code.replace(point,'        if (ubatch.n_tokens == 1) ts_capture(cur, name, il);\n'+point)
file.write_text(code)
PY
  touch "$src/.prepared"
fi
# Patch a clean copy of this one file, including on an existing capture build.
python3 - "$checkout" "$ref" "$src" "$PWD/masks.hpp" <<'PY'
from pathlib import Path
import subprocess,sys
repo,ref,src,header=sys.argv[1:]
file=Path(src)/"src/llama-graph.cpp"
code=subprocess.check_output(["git","-C",repo,"show",ref+":src/llama-graph.cpp"],text=True)
code=code.replace('// dedup helpers', '#include "tokenscope-masks.hpp"\n\n// dedup helpers',1)
for name,kind in [('kqv_out',0),('ffn_swiglu',1)]:
    key=f'cb(cur, "{name}", il);'
    assert key in code
    code=code.replace(key,f'cur = ts_gate(ctx0, res, cur, il, {kind});\n        '+key)
for path,data in [(file,code),(file.with_name("tokenscope-masks.hpp"),Path(header).read_text())]:
    if not path.exists() or path.read_text()!=data:path.write_text(data)
PY
cmake -S . -B "$dest/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DLLAMA_SOURCE="$src" \
  -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=ON -DGGML_METAL=ON \
  -DGGML_METAL_EMBED_LIBRARY=ON -DGGML_CCACHE=OFF -DLLAMA_BUILD_COMMON=OFF -DLLAMA_BUILD_TESTS=OFF \
  -DLLAMA_BUILD_TOOLS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_APP=OFF
cmake --build "$dest/build" --target tokenscope-granite --parallel 7
