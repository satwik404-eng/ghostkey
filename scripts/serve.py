"""Foreground or detached loopback launcher for the project-local environment."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.request import urlopen
import webbrowser

ROOT = Path(__file__).resolve().parents[1]


def running(url):
    try:
        with urlopen(url + "/api/status", timeout=.6) as response:
            return "architectures" in json.load(response)
    except (HTTPError, URLError, ValueError, TimeoutError):
        return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--detach", action="store_true")
    parser.add_argument("--open", action="store_true", dest="open_browser")
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error("port must be between 1024 and 65535")
    if not (ROOT / "frontend" / "dist" / "index.html").is_file():
        parser.error("run scripts/setup.sh first to build the frontend")
    url = f"http://127.0.0.1:{args.port}"
    data = Path(os.environ.get("GHOSTKEY_DATA_DIR", ROOT / "data")).resolve()
    data.mkdir(parents=True, exist_ok=True, mode=0o700)
    env = {**os.environ, "GHOSTKEY_DATA_DIR": str(data)}
    command = [sys.executable, "-m", "uvicorn", "ghostkey.server:app", "--host", "127.0.0.1",
               "--port", str(args.port), "--no-access-log", "--ws-max-size", "1600000"]
    if running(url):
        print(f"GHOSTKEY is already available at {url}")
        if args.open_browser:
            webbrowser.open(url)
        return
    if not args.detach and not args.open_browser:
        os.chdir(ROOT)
        os.execve(sys.executable, command, env)
    log = data / "server.log"
    with log.open("ab") as output:
        worker = subprocess.Popen(command, cwd=ROOT, env=env, stdout=output, stderr=output,
                                  stdin=subprocess.DEVNULL, start_new_session=args.detach)
    deadline = monotonic() + 28
    while monotonic() < deadline and worker.poll() is None and not running(url):
        sleep(.2)
    if worker.poll() is not None or not running(url):
        if worker.poll() is None:
            worker.terminate()
        parser.exit(1, f"GHOSTKEY could not start. See {log}\n")
    (data / "server.pid").write_text(str(worker.pid) + "\n")
    print(f"GHOSTKEY running at {url} (PID {worker.pid})")
    if args.open_browser:
        webbrowser.open(url)
    if not args.detach:
        try:
            worker.wait()
        except KeyboardInterrupt:
            pass
        finally:
            if worker.poll() is None:
                worker.terminate()


if __name__ == "__main__":
    main()
