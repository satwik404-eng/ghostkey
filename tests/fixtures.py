"""Deterministic, labelled test strokes; never seed the personal workspace."""
import math
import random

NAMES = ("normal", "distress", "invalid")


def stroke(kind, index=0):
    rng = random.Random(index)
    angle = rng.uniform(-.018, .018)
    frames = []
    for i in range(40):
        z = i / 39
        if kind == "normal":
            x, y = 50 + 160*z, 65 + 34*math.sin(z*math.tau)
        elif kind == "distress":
            x, y = 120 + 63*math.sin(z*math.tau), 120 - 63*math.cos(z*math.tau)
        else:
            x, y = 110 + 22*math.sin(z*math.tau*3.5), 35 + 140*z
        frames.append({"x": x + rng.uniform(-.7,.7) + angle*y, "y": y + rng.uniform(-.7,.7),
                       "t": i * (12 + index*.17)})
    return frames
