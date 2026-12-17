"""Read Arduino mouse reports and relay them to the local macOS helper."""
import os
from pathlib import Path
import stat
import subprocess
import time

def pointer_report(line):
    try:
        prefix, x, y, buttons = line.rstrip().split(b",")
        x, y, buttons = int(x), int(y), int(buttons)
    except ValueError:
        return None
    if prefix == b"P" and -127 <= x <= 127 and -127 <= y <= 127 and buttons in (0, 1, 2):
        return x, y, buttons
    return None


class MacPointer:
    def __init__(self):
        root = Path(__file__).resolve().parents[1]
        data = Path(os.environ.get("GHOSTKEY_DATA_DIR", root / "data"))
        self.directory = data / "wired-pointer"
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.fifo = self.directory / "pointer.fifo"
        self.status = self.directory / "permission"
        try:
            os.mkfifo(self.fifo, 0o600)
        except FileExistsError:
            if not stat.S_ISFIFO(self.fifo.lstat().st_mode):
                raise OSError("The local pointer endpoint is not a FIFO.")
        self.fd = None
        self.buttons = 0
        self.next_launch = 0.
        self.application = root / "Wired Mouse.app"

    def permitted(self):
        try:
            if time.time() - self.status.stat().st_mtime < 2:
                return self.status.read_text() == "allowed"
        except FileNotFoundError:
            pass
        if time.monotonic() >= self.next_launch:
            subprocess.run(["/usr/bin/open", "-g", "-a", str(self.application), "--args",
                            str(self.directory)], check=False)
            self.next_launch = time.monotonic() + 10.
        return False

    def post(self, x, y, buttons):
        if not (x or y or buttons != self.buttons):
            return
        try:
            if self.fd is None:
                self.fd = os.open(self.fifo, os.O_WRONLY | os.O_NONBLOCK)
            os.write(self.fd, f"{x},{y},{buttons}\n".encode("ascii"))
            self.buttons = buttons
        except BlockingIOError:
            # Keep the button state so the next report can retry a transition.
            return
        except OSError:
            if self.fd is not None:
                os.close(self.fd)
            self.fd = None

    def release(self):
        self.post(0, 0, 0)
