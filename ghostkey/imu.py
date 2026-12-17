"""Separate MPU6050 input pipeline for timestamped USB serial frames."""
from collections import deque
from dataclasses import dataclass
import json
import logging
from math import atan2, degrees, hypot
import os
from threading import Event, Lock, Thread
from time import monotonic
import numpy as np

LOG = logging.getLogger(__name__)


@dataclass(frozen=True)
class IMUFrame:
    t: float
    ax: float
    ay: float
    az: float
    gx: float
    gy: float
    gz: float


class MPU6050InputProvider:
    name = "mpu6050"

    def __init__(self):
        self.calibration = deque(maxlen=100)
        self.bias = None
        self.filtered = None
        self.last = None
        self.angles = np.zeros(2)
        self.quiet = 0
        self.pre_roll = deque(maxlen=15)
        self.window = []
        self.completed = deque(maxlen=5)

    def push(self, frame):
        a = np.asarray([frame.ax, frame.ay, frame.az], dtype=float)
        g = np.asarray([frame.gx, frame.gy, frame.gz], dtype=float)
        if not np.isfinite(np.r_[frame.t, a, g]).all() or np.max(np.abs(a)) > 17 or np.max(np.abs(g)) > 2100:
            raise ValueError("Invalid IMU telemetry")
        if self.last is not None and frame.t <= self.last:
            raise ValueError("IMU timestamps must advance")
        dt = .01 if self.last is None else min((frame.t - self.last) / 1000, .1)
        self.last = frame.t
        if self.bias is None:
            if np.linalg.norm(g) > 6 or abs(np.linalg.norm(a) - 1.) > .12:
                self.calibration.clear()
                return None
            self.calibration.append(np.r_[a, g])
            if len(self.calibration) < self.calibration.maxlen:
                return None
            stationary = np.asarray(self.calibration)
            if stationary[:, :3].std(0).max() > .035 or stationary[:, 3:].std(0).max() > 1.5:
                return None
            mean_accel = stationary[:, :3].mean(0)
            # Gravity remains for orientation. Remove only measured scale/offset along its initial axis.
            self.bias = np.r_[mean_accel - mean_accel / np.linalg.norm(mean_accel),
                              stationary[:, 3:].mean(0)]
            self.angles = np.array([degrees(atan2(-a[0], hypot(a[1], a[2]))),
                                    degrees(atan2(a[1], a[2]))])
        raw = np.r_[a, g] - self.bias
        alpha = dt / (.035 + dt)
        self.filtered = raw if self.filtered is None else self.filtered + alpha * (raw - self.filtered)
        ax, ay, az, gx, gy, gz = self.filtered
        tilt = np.array([degrees(atan2(-ax, hypot(ay, az))), degrees(atan2(ay, az))])
        gyro_angles = self.angles + dt * np.array([gy, gx])
        tilt_error = (tilt - gyro_angles + 180.) % 360. - 180.
        gravity_weight = dt / (.48 + dt) if abs(np.linalg.norm(self.filtered[:3]) - 1) < .2 else 0.
        self.angles = gyro_angles + gravity_weight * tilt_error
        values = {"t": frame.t, "accel": [ax, ay, az], "gyro": [gx, gy, gz],
                  "pitch": self.angles[0], "roll": self.angles[1]}
        moving = abs(np.linalg.norm(raw[:3]) - 1) > .13 or np.linalg.norm(raw[3:]) > 24
        if moving and not self.window:
            self.window = list(self.pre_roll)
        if moving or self.window:
            self.window.append(values)
            self.quiet = 0 if moving else self.quiet + 1
            if self.quiet >= 22 or len(self.window) >= 450:
                if len(self.window) >= 30:
                    self.completed.append(self.window)
                self.window = []
                self.quiet = 0
        self.pre_roll.append(values)
        return values


class IMUReader:
    def __init__(self, port=None):
        self.port = port
        self.payload = {"mode": "simulation", "connected": False, "frame": None, "windows": 0,
                        "state": "No sensor stream"}
        self.changed = 0
        self.lock = Lock()
        self.stop_event = Event()
        self.thread = None
        self.pointer = None
        self.browser_pointer = None
        if port and os.environ.get("GHOSTKEY_WIRED_MOUSE") == "1":
            from .wired_mouse import MacPointer
            self.pointer = MacPointer()
            self.payload["pointer"] = "awaiting_permission"

    def status(self):
        with self.lock:
            result = dict(self.payload)
            if result["connected"] and monotonic() - self.changed > 2:
                result.update(connected=False, state="Sensor stream timed out", mode="simulation", frame=None)
            return result

    def update(self, **kwargs):
        with self.lock:
            self.changed = monotonic()
            self.payload.update(kwargs)

    def start(self):
        if self.port:
            self.thread = Thread(target=self.read, name="ghostkey-imu", daemon=True)
            self.thread.start()

    def stop(self):
        self.stop_event.set()
        if self.thread:
            self.thread.join(timeout=2)

    def read(self):
        import serial
        from .wired_mouse import pointer_report
        while not self.stop_event.is_set():
            try:
                stream = serial.Serial(baudrate=115200, timeout=.4)
                stream.dtr = stream.rts = False
                stream.port = self.port
                with stream:
                    provider = MPU6050InputProvider()
                    self.update(connected=True, state="Calibrating at rest", mode="sensor", frame=None)
                    count = 0
                    next_heartbeat = last_report = 0.
                    wired_requested = False
                    while not self.stop_event.is_set():
                        now = monotonic()
                        browser_pointer = self.browser_pointer
                        if (self.pointer or browser_pointer or wired_requested) and now >= next_heartbeat:
                            permitted = browser_pointer is not None or (self.pointer is not None and self.pointer.permitted())
                            if permitted:
                                stream.write(b"W")
                                if not wired_requested or now - last_report > 1.5:
                                    self.update(pointer="waiting_for_wired_reports")
                            else:
                                if wired_requested:
                                    stream.write(b"B")
                                self.update(pointer="awaiting_permission")
                            wired_requested = permitted
                            next_heartbeat = now + .4
                        if self.pointer and now - last_report > .25:
                            self.pointer.release()
                        line = stream.read_until(b"\n", 512)
                        if not line:
                            continue
                        if line.startswith(b"P,"):
                            if wired_requested and (report := pointer_report(line)) is not None:
                                last_report = monotonic()
                                if browser_pointer:
                                    if self.pointer:
                                        self.pointer.release()
                                    browser_pointer(report)
                                    link = "canvas_usb"
                                elif self.pointer:
                                    self.pointer.post(*report)
                                    link = "wired"
                                else:
                                    continue
                                if self.payload.get("pointer") != link:
                                    self.update(pointer=link)
                            continue
                        if line.strip() == b"WRIST MOUSE":
                            provider = MPU6050InputProvider()
                            self.update(connected=True, state="Calibrating at rest", mode="sensor", frame=None)
                            continue
                        try:
                            frame = IMUFrame(**json.loads(line))
                            processed = provider.push(frame)
                        except (ValueError, TypeError):
                            continue
                        if provider.completed:
                            window = provider.completed.popleft()
                            count += 1
                            directory = os.environ.get("GHOSTKEY_IMU_CAPTURE")
                            if directory:
                                from pathlib import Path
                                from .store import new_id
                                target = Path(directory)
                                target.mkdir(parents=True, exist_ok=True, mode=0o700)
                                (target / f"{new_id()}.json").write_text(json.dumps(window))
                        self.update(connected=True, state="Streaming" if processed else "Calibrating at rest",
                                    mode="sensor", frame=processed, windows=count)
            except (OSError, serial.SerialException):
                LOG.warning("IMU serial connection unavailable; retrying")
                self.update(connected=False, state="Serial port unavailable", mode="simulation", frame=None)
                self.stop_event.wait(2)
            finally:
                if self.pointer:
                    self.pointer.release()
