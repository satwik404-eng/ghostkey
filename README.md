# GHOSTKEY

GHOSTKEY is a local research console for recording personal gestures, comparing learned recognition models and testing virtual access. SQLite, event history, checkpoints and TensorBoard logs stay on the computer. The application listens on `127.0.0.1`.

## Start here

1. Open [Data Laboratory](http://127.0.0.1:8787/lab). Select a class, draw one continuous stroke inside the canvas and select **Save recording**. Choose your own gestures for normal and silent distress. Record a varied mix of movements for the invalid class.
2. Start with at least four originals per used class. For meaningful evaluation, collect more examples across separate days, speeds and positions. Create **Reserved validation** and **Independent test** sessions in the Data Laboratory before recording their examples. Include every trained class in each reserved partition.
3. Open [Neural Foundry](http://127.0.0.1:8787/foundry). Leave the device on **Auto** and choose an architecture or **Compare all six**. The status stream shows measured progress and allocations as training runs.
4. Open [Model Observatory](http://127.0.0.1:8787/observatory). Compare validation results, test counts, CPU latency, model size and unknown-gesture outcomes. Activate a checkpoint when you are ready to try it.
5. Open [Authentication Terminal](http://127.0.0.1:8787/terminal) and draw. Keep [Administrator Console](http://127.0.0.1:8787/admin) open in another tab to receive private events. Retrieve the administrator key from `data/admin.key` locally. A normal grant and a silent-distress grant return the same public response.

The terminal denies uncertain attempts and starts in deny-by-default mode before a checkpoint is activated. This project controls virtual access only and the alert remains in the local console.

## Air mouse and hosted demo

Select **Hover to draw (air mouse)** above the canvas. You can toggle it with Tab and Space. Tab to **Arm hover drawing**, press Enter, and move inside the canvas. Press Enter to finish or Escape to cancel. The Data Laboratory then offers **Save recording**. Terminal mode verifies the stroke on completion.

Vercel builds the `frontend/` directory only. Its public demo runs pointer capture entirely in the browser. **Open Mac workspace** opens the corresponding route on the local GHOSTKEY server. Start that local server to save samples, train models, receive administrator events or use the physical sensor. Vercel receives the frontend source and assets for the build. The SQLite database, checkpoints and device stream all remain on your Mac.

## macOS setup and launch

Install [uv](https://docs.astral.sh/uv/getting-started/installation/) and Node.js 22 or newer. From the repository root, run:

```sh
./scripts/setup.sh
.venv/bin/python scripts/serve.py --open
```

The macOS Finder launcher is `Launch GHOSTKEY.command`. Use `--detach` for a persistent background launch and `--port 8788` to choose a different local port. The background PID and log are in `data/server.pid` and `data/server.log`. To stop a foreground run, use Ctrl+C. For a detached run, check the PID and process arguments before sending that process SIGTERM. The next launch restores the last active checkpoint and keeps recordings and events.

`GHOSTKEY_PYTHON` can point to a compatible Python executable or minor-version selector. Dependencies are locked in `uv.lock` and `frontend/package-lock.json`. The live system was set up with Python 3.14 and Node.js 24 on this Mac.

## Windows / NVIDIA

From PowerShell in the repository root:

```powershell
uv sync --locked --python 3.14
npm --prefix frontend ci
npm --prefix frontend run build
.\.venv\Scripts\python.exe scripts\serve.py --open
```

Use an NVIDIA driver and PyTorch CUDA wheel compatible with Blackwell / the RTX 5050. Check the selected wheel and driver against the [PyTorch CUDA guidance](https://pytorch.org/blog/pytorch-2-12-release-blog/) and the [official installation selector](https://docs.pytorch.org/get-started/locally/). If the default environment resolves to a CPU-only build on your Windows configuration, use the official CUDA wheel index with `uv pip install --python .\.venv\Scripts\python.exe` and the version recommended by the selector. Confirm CUDA availability with `import torch; print(torch.cuda.is_available(), torch.version.cuda)`.

## Compute and GPU budget

Auto device selection prefers CUDA, then MPS, then CPU. Explicitly selecting a device unavailable to PyTorch returns a usable-device message. MPS trains in FP32. CUDA supports mixed-precision training and appropriate driver telemetry. The full GPU is available to training without artificial model or dataset inflation.

**Mouse authentication runs entirely on the CPU, including preprocessing and model inference. Its model workload uses 0% GPU, below the 85% ceiling.** The system-wide GPU reading can include concurrent training, the OS compositor or WebGL elsewhere. Digital Twin only renders when its pose or viewport changes. On supported Apple hosts, the dashboard reads device-wide utilisation from IORegistry and PyTorch reports MPS allocation and driver memory. GPU percentages are device-wide samples, not attribution to this process.

## Local data and operations

- `data/ghostkey.sqlite3` stores originals, preprocessed features, sessions, experiment results and authentication events. Save export files only where you want those data copied.
- `data/runs/<run-id>/` contains portable PyTorch checkpoints. DTW checkpoint files contain reference features. Treat both checkpoints and recordings as sensitive local files.
- Set `GHOSTKEY_DATA_DIR` to launch with another workspace. The default directory is created with private permissions. A local key file is generated on first launch. You can instead provide `GHOSTKEY_ADMIN_KEY` through your environment. Administrator cookies are HTTP-only, same-site and expire after eight hours or on server restart.
- Back up with the server stopped by copying the entire data directory with permissions intact. Deleting a recording frees it from future datasets. Existing checkpoints and exports retain their recorded state until replaced or removed.
- To open TensorBoard on loopback, run `.venv/bin/tensorboard --logdir data/runs --host 127.0.0.1 --port 6006`. Each neural run logs the measured epoch metrics. DTW has no training epochs.
- To run tests against isolated data, see [Verification](docs/VERIFICATION.md). For the research protocol and limitations, see [Methodology](docs/RESEARCH.md). For the hardware gate and deployment plan, see [Hardware integration](docs/HARDWARE.md).

## Repository map

| Location | Responsibility |
|---|---|
| `ghostkey/features.py` | Pointer provider, temporal features, augmentation and synthetic stress variants |
| `ghostkey/models.py` | DTW and compact PyTorch encoders |
| `ghostkey/training.py` | Optimisation, GPU telemetry, model packaging and experimental projections |
| `ghostkey/evaluation.py` | Original-first partitions, validation calibration and test metrics |
| `ghostkey/server.py`, `store.py` | Loopback API, WebSockets, administrator access and durable local storage |
| `ghostkey/imu.py`, `hardware/GhostKeyIMU` | Independent inertial telemetry provider and USB firmware |
| `frontend/` | React, TypeScript, Vite, Tailwind, Motion and Three.js console |

Original canvas and Three.js graphics are built from project code. Inter, Space Grotesk and IBM Plex Mono are bundled locally under their [SIL Open Font License documentation](https://fontsource.org/). Icons use [Lucide’s license](https://lucide.dev/license).
