#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -f frontend/dist/index.html || ! -x .venv/bin/python ]]; then
  echo "Run scripts/setup.sh before running the browser suite."
  exit 1
fi
test_root="${GHOSTKEY_TEST_ROOT:-$PWD/.cache}"
mkdir -p "$test_root"
test_data="$(mktemp -d "$test_root/browser.XXXXXX")"
port="$(
  .venv/bin/python - <<'PY'
import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])
PY
)"
key="$(.venv/bin/python -c 'import secrets; print(secrets.token_urlsafe(24))')"
GHOSTKEY_DATA_DIR="$test_data" GHOSTKEY_ADMIN_KEY="$key" .venv/bin/python -m uvicorn \
  ghostkey.server:app --host 127.0.0.1 --port "$port" --no-access-log > "$test_data/server.log" 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
for attempt in {1..50}; do
  if ! kill -0 "$server_pid" 2>/dev/null; then
    cat "$test_data/server.log"
    exit 1
  fi
  if curl -fsS "http://127.0.0.1:$port/api/status" > /dev/null 2>&1; then
    GHOSTKEY_E2E_URL="http://127.0.0.1:$port" GHOSTKEY_E2E_KEY="$key" npm --prefix frontend test
    exit
  fi
  sleep .2
done
cat "$test_data/server.log"
exit 1
