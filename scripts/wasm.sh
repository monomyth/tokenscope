#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
"${CC:-clang}" --target=wasm32 -nostdlib -O3 -ffast-math -msimd128 \
  -Wl,--no-entry -Wl,--export=initialize -Wl,--export=project -Wl,--export=__heap_base \
  -Wl,--strip-all -o web/matmul.wasm web/matmul.c
chmod 644 web/matmul.wasm
