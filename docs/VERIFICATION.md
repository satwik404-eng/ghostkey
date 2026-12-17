# Verification

Run the Python suite from the repository root after setup.

```sh
GHOSTKEY_DATA_DIR="$PWD/.cache/pytest-app" .venv/bin/pytest -q
GHOSTKEY_TEST_DEVICE=mps GHOSTKEY_TEST_TRIALS=1 \
  GHOSTKEY_DATA_DIR="$PWD/.cache/pytest-metal" .venv/bin/pytest -q
```

The first command exercises CPU fallback. The second requires an MPS-capable environment outside any graphics-restricted sandbox. The integration test trains all five neural architectures, runs DTW, exercises Optuna, checks partition membership, validates checkpoint export and reload, and checks that normal and distress grants have identical public payloads. The private administrator stream alone identifies a successful distress gesture. The suite also checks pressure fallback, origin checks, unknown rejection, exact-duplicate handling and sensor segmentation.

Run the browser checks with Google Chrome installed.

```sh
npm --prefix frontend run build
./scripts/browser-test.sh
```

The script creates an isolated SQLite workspace and binds to a temporary loopback port. The four Chrome cases cover desktop and narrow-screen accessibility with axe, pointer drawing and persistence, replay and augmentation, deletion, private WebSocket audit, real training and activation, and the keyboard-operated Digital Twin. Test strokes are synthetic. The personal workspace remains available for real capture.

## Firmware compile checks

| Target | Compile result | Sketch flash | Static global RAM |
|---|---:|---:|---:|
| Classic ESP32 · Arduino core 4.0.0 | Passed | 315,017 bytes | 24,608 bytes |
| Arduino Uno R3 · AVR core 1.8.8 | Passed | 6,442 bytes | 463 bytes |

These are compile-time sizes for the serial telemetry reader. They do not measure the eventual TinyML model's flash, peak RAM or latency.

## USB bench check

The GHOSTKEY sketch was uploaded to the connected ESP32-D0WD-V3 and its flash hashes verified. The host parsed 343 consecutive six-axis frames with zero rejected lines and a median interval of 10 ms. A separate six-second reading showed a median acceleration magnitude of 0.958 g and median raw gyro magnitude of 21.76 °/s. The stationary calibration gate remained closed, so calibrated orientation is still unverified.

## Remaining evidence

Personal accuracy and false-acceptance estimates require real, independently collected gesture sessions. The consenting-volunteer case needs volunteer data. Physical orientation, ESP32 Wi-Fi notifications and on-device inference require further bench work. The CUDA code path requires validation on the NVIDIA machine. The application is a loopback prototype for virtual access.
