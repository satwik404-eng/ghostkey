#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -x .venv/bin/python || ! -f frontend/dist/index.html ]]; then
  scripts/setup.sh
fi
if [[ -z "${GHOSTKEY_IMU_PORT:-}" && -c /dev/cu.usbserial-0001 ]]; then
  export GHOSTKEY_IMU_PORT=/dev/cu.usbserial-0001
fi
if [[ -n "${GHOSTKEY_IMU_PORT:-}" ]]; then
  export GHOSTKEY_WIRED_MOUSE="${GHOSTKEY_WIRED_MOUSE:-1}"
fi
exec .venv/bin/python scripts/serve.py --open
