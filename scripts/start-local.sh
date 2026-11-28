#!/bin/bash
set -eu
cd "$(dirname "$0")/.."

if [ ! -f backend/.env ] || [ ! -x processor/.venv/bin/python ]; then
  echo "Set up backend/.env and processor/.venv as described in SETUP.md." >&2
  exit 1
fi

# Use the real Supabase configuration from backend/.env.
export LOCAL_DEMO=0
export ENABLE_OCR="${ENABLE_OCR:-1}"
if [ -z "${TESSDATA_PREFIX:-}" ] && [ -r processor/.tessdata/eng.traineddata ]; then
  export TESSDATA_PREFIX="$PWD/processor/.tessdata"
fi
export PORT=3101
export FRONTEND_ORIGIN=http://127.0.0.1:5174
export PROCESSOR_URL=http://127.0.0.1:5101
export PROCESSOR_TOKEN
PROCESSOR_TOKEN=$(node --env-file=backend/.env -e 'const token = process.env.PROCESSOR_TOKEN; if (!token) process.exit(1); process.stdout.write(token)')

(cd processor && exec .venv/bin/python -m gunicorn --bind 127.0.0.1:5101 --workers 1 app:app) &
processor_pid=$!
(cd backend && exec node --env-file=.env src/server.js) &
backend_pid=$!
VITE_API_BASE_URL=http://127.0.0.1:3101 node frontend/node_modules/vite/bin/vite.js frontend --host 127.0.0.1 --port 5174 --strictPort &
frontend_pid=$!
cleanup() {
  kill "$processor_pid" "$backend_pid" "$frontend_pid" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 0' INT TERM
wait "$backend_pid"
