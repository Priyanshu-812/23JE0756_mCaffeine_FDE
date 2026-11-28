#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
case "${1:-}" in
  --fresh)
    export LOCAL_DEMO_DATA_DIR
    LOCAL_DEMO_DATA_DIR=$(mktemp -d "${TMPDIR:-/tmp}/pep-fresh.XXXXXX")
    export LOCAL_DEMO_WEB_PORT=5176 LOCAL_DEMO_API_PORT=3103 LOCAL_DEMO_PROCESSOR_PORT=5103
    ;;
  "") ;;
  *) echo "Usage: bash scripts/local-demo.sh [--fresh]" >&2; exit 2 ;;
esac
if [ ! -x processor/.venv/bin/python ]; then
  echo "Create processor/.venv and install processor/requirements.txt first." >&2
  exit 1
fi

export LOCAL_DEMO=1
export ENABLE_OCR=0
backend_port=${LOCAL_DEMO_API_PORT:-3101}
frontend_port=${LOCAL_DEMO_WEB_PORT:-5174}
processor_port=${LOCAL_DEMO_PROCESSOR_PORT:-5101}
export PROCESSOR_URL="http://127.0.0.1:$processor_port"
export PROCESSOR_TOKEN
PROCESSOR_TOKEN=$(node -e 'console.log(require("node:crypto").randomUUID())')

(cd processor && exec .venv/bin/python -m gunicorn --bind "127.0.0.1:$processor_port" --workers 1 --timeout 45 app:app) &
processor_pid=$!
PORT="$backend_port" FRONTEND_ORIGIN="http://127.0.0.1:$frontend_port" node backend/src/server.js &
backend_pid=$!
VITE_API_BASE_URL="http://127.0.0.1:$backend_port" node frontend/node_modules/vite/bin/vite.js frontend --host 127.0.0.1 --port "$frontend_port" --strictPort &
frontend_pid=$!
cleanup() {
  kill "$processor_pid" "$backend_pid" "$frontend_pid" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 0' INT TERM
wait "$backend_pid"
