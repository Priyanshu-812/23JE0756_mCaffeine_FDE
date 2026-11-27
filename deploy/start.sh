#!/bin/bash
set -eu

/app/venv/bin/gunicorn --chdir /app/processor --bind 127.0.0.1:5001 --workers 1 --timeout 45 app:app &
processor_pid=$!
node src/server.js &
api_pid=$!

stop_children() {
  kill "$processor_pid" "$api_pid" 2>/dev/null || true
  wait "$processor_pid" "$api_pid" 2>/dev/null || true
}
trap stop_children EXIT
trap 'exit 0' TERM INT
wait -n "$processor_pid" "$api_pid"
