from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
Id = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]{1,36}$")]
Challenge = Literal["random", "incomplete", "similar", "reversed", "fast", "slow", "volunteer"]


class Point(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")

    x: float = Field(ge=0, le=20_000)
    y: float = Field(ge=0, le=20_000)
    t: float = Field(ge=0, le=60_000)
    p: float | None = Field(default=None, ge=0, le=1)


class Drawing(BaseModel):
    points: list[Point] = Field(min_length=5, max_length=8192)
    pointer: Literal["mouse", "pen", "touch"] = "mouse"

    def raw(self):
        points = [point.model_dump(exclude_none=True) for point in self.points]
        pressure = [p["p"] for p in points if "p" in p]
        if not any(0 < value <= 1 and value != .5 for value in pressure):
            for point in points:
                point.pop("p", None)
        return points


class Sample(Drawing):
    class_id: Id
    session_id: Id
    challenge: Challenge | None = None
    volunteer_consent: bool = False


class ClassIn(BaseModel):
    name: Name
    role: Literal["normal", "distress", "invalid"] = "invalid"


class SessionIn(BaseModel):
    name: Name
    kind: Literal["development", "validation", "test"] = "development"


class Preview(BaseModel):
    seed: int = Field(default=42, ge=0, le=2**31 - 1)
    rotation: float = Field(default=0, ge=0, le=8)
    distortion: float = Field(default=0, ge=0, le=.035)


class Training(Preview):
    model: Literal["all", "dtw", "mlp", "cnn", "gru", "transformer", "siamese"] = "all"
    epochs: int = Field(default=25, ge=1, le=240)
    batch: int = Field(default=24, ge=2, le=512)
    lr: float = Field(default=.001, ge=.000001, le=.05)
    augmentations: int = Field(default=1, ge=0, le=8)
    trials: int = Field(default=0, ge=0, le=25)
    restarts: int = Field(default=1, ge=1, le=12)
    device: Literal["auto", "mps", "cuda", "cpu"] = "auto"


class Unlock(BaseModel):
    key: str = Field(min_length=1, max_length=256)
