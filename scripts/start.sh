#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin"
export NEXT_TELEMETRY_DISABLED=1
export STUDIO_PORT="${STUDIO_PORT:-3000}" STUDIO_API_PORT="${STUDIO_API_PORT:-8000}"
for port in "$STUDIO_PORT" "$STUDIO_API_PORT"; do
 if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "端口 $port 正在使用。";exit 1;fi
done
if [ ! -f frontend/.next/BUILD_ID ]; then (cd frontend && npm run build);fi
(cd backend && exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "$STUDIO_API_PORT" --no-access-log) &
be=$!
cleanup(){ kill "$be" "${front:-$be}" 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 0' INT TERM
for i in {1..80}; do
  kill -0 "$be" 2>/dev/null || exit 1
  if curl -fs -H 'X-Studio: local' "http://127.0.0.1:$STUDIO_API_PORT/api/v1/episodes" >/dev/null; then break; fi
  sleep .1
done
(cd frontend && exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$STUDIO_PORT") &
front=$!
wait "$front"
