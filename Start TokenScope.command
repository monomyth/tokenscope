#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
url='http://127.0.0.1:4371/#systems/agents'
if curl -fsS --max-time 1 http://127.0.0.1:4371/api/status 2>/dev/null | grep -q '"protocol":1'; then
  open "$url"
  exit
fi
worker=live/target/granite/build/tokenscope-granite
if [[ ! -x "$worker" || live/granite/worker.cpp -nt "$worker" || live/granite/masks.hpp -nt "$worker" || live/granite/build.sh -nt "$worker" ]]; then
  live/granite/build.sh
fi
cargo build --offline --locked --manifest-path live/Cargo.toml
(
  for attempt in {1..60}; do
    if curl -fsS --max-time 1 http://127.0.0.1:4371/api/status 2>/dev/null | grep -q '"protocol":1'; then
      open "$url"
      exit
    fi
    sleep .3
  done
) &
exec ./live/target/debug/tokenscope
