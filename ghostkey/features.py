"""Versioned pointer features and train-only transformations."""
from dataclasses import dataclass
import math
import numpy as np

STEPS = 64
VERSION = 1
CHANNELS = ("x", "y", "dx", "dy", "vx", "vy", "speed", "ax", "ay", "sin", "cos",
            "turn", "curvature", "pause", "segment", "duration")
CHALLENGES = ("random", "incomplete", "similar", "reversed", "fast", "slow", "volunteer")


@dataclass(frozen=True)
class MouseInputProvider:
    name: str = "pointer"

    def transform(self, points):
        return preprocess(points)


def arrays(points):
    data = np.asarray([[p["x"], p["y"], p["t"]] for p in points], dtype=np.float64)
    if data.ndim != 2 or len(data) < 5 or not np.isfinite(data).all():
        raise ValueError("Draw a continuous gesture with at least five points.")
    if (np.diff(data[:, 2]) < 0).any():
        raise ValueError("Pointer timestamps must be in chronological order.")
    # Equal timestamps are possible on platforms with timer coarsening.
    # Retain the latest coordinate of each equal-time group for interpolation.
    data = data[np.r_[np.diff(data[:, 2]) > 0, True]]
    if len(data) < 3:
        raise ValueError("Draw for longer to produce a measurable trajectory.")
    data[:, 2] = (data[:, 2] - data[0, 2]) / 1000
    if data[-1, 2] > 60 or data[-1, 2] < .025:
        raise ValueError("Gesture duration must be between 25 ms and 60 seconds.")
    if np.ptp(data[:, :2], axis=0).max() < 4:
        raise ValueError("Move at least four canvas pixels.")
    return data[:, :2], data[:, 2]


def preprocess(points):
    xy, t = arrays(points)
    duration = t[-1]
    # Uniform time resampling keeps velocity differences and pauses observable.
    u = np.linspace(0, duration, STEPS)
    xy = np.stack([np.interp(u, t, values) for values in xy.T], axis=1)
    scale = max(np.ptp(xy, axis=0).max(), 1e-6)
    xy = (xy - xy[0]) / scale
    delta = np.diff(xy, axis=0, prepend=xy[:1])
    velocity = np.gradient(xy, u, axis=0)
    acceleration = np.gradient(velocity, u, axis=0)
    speed = np.linalg.norm(velocity, axis=1)
    direction = np.unwrap(np.arctan2(velocity[:, 1], velocity[:, 0]))
    turns = np.diff(direction, prepend=direction[0])
    turns[speed < .015] = 0
    curvature = turns / np.maximum(np.linalg.norm(delta, axis=1), .008)
    compress = lambda v: np.sign(v) * np.log1p(np.abs(v))
    features = np.column_stack((xy, delta, compress(velocity), np.log1p(speed),
                               compress(acceleration), np.sin(direction), np.cos(direction),
                               turns, compress(curvature), speed < .025,
                               np.linalg.norm(delta, axis=1), np.full(STEPS, np.log1p(duration))))
    return features.astype(np.float32), {
        "duration": round(duration * 1000, 2), "distance": round(float(np.linalg.norm(
            np.diff(xy, axis=0), axis=1).sum() * scale), 2),
        "speed": (speed * scale).round(3).tolist(),
        "acceleration": (np.linalg.norm(acceleration, axis=1) * scale).round(3).tolist(),
        "direction": direction.round(5).tolist(), "curvature": curvature.round(5).tolist(),
        "pauses": int(np.count_nonzero(np.diff(np.r_[False, speed < .025].astype(int)) == 1)),
        "turns": int(np.count_nonzero(np.abs(turns) > math.pi / 5)),
    }


def make_points(xy, t):
    return [{"x": float(x), "y": float(y), "t": float(s * 1000)}
            for (x, y), s in zip(xy, t, strict=True)]


def augment(points, rng, rotation=0., distortion=0.):
    """Small transformations. Rotation and geometric distortion require explicit opt-in."""
    xy, t = arrays(points)
    scale = np.ptp(xy, axis=0).max()
    relative_time = t / t[-1]
    theta = np.radians(rng.uniform(-rotation, rotation))
    matrix = np.array([[np.cos(theta), -np.sin(theta)], [np.sin(theta), np.cos(theta)]])
    origin = xy[0].copy()
    xy = origin + (xy - origin) @ matrix.T * rng.uniform(.95, 1.05, size=(1, 1))
    phase = rng.uniform(0, 2 * np.pi)
    xy += scale * distortion * np.sin(2 * np.pi * relative_time[:, None] + phase)
    xy += rng.uniform(-.07, .07, (1, 2)) * scale + rng.normal(0, .002, xy.shape) * scale
    warped = relative_time ** rng.uniform(.94, 1.06) * np.clip(t[-1] * rng.uniform(.91, 1.09), .025, 60)
    keep = rng.random(len(xy)) > .075
    keep[[0, -1]] = True
    if keep.sum() < 5:
        keep[:] = True
    return make_points(xy[keep], warped[keep])


def stress_variants(points, rng):
    xy, t = arrays(points)
    midpoint = max(5, (len(xy) * 2) // 3)
    span = np.ptp(xy, axis=0).max()
    warped = xy.copy()
    warped[:, 1] += span * .18 * np.sin(t / t[-1] * 2 * np.pi)
    return {"random": make_points(xy[0] + np.cumsum(rng.normal(0, span / 9, xy.shape), axis=0), t),
            "incomplete": make_points(xy[:midpoint], t[:midpoint]),
            "similar": make_points(warped, t),
            "reversed": make_points(xy[::-1], t[-1] - t[::-1]),
            "fast": make_points(xy, t * .36), "slow": make_points(xy, t * 2.6)}
