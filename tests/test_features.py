import numpy as np
import pytest
from ghostkey.evaluation import calibrate, decisions, partitions
from ghostkey.features import CHANNELS, STEPS, augment, preprocess
from ghostkey.imu import IMUFrame, MPU6050InputProvider
from ghostkey.models import dtw_logits
from ghostkey.wired_mouse import pointer_report
from .fixtures import NAMES, stroke


def test_temporal_features_and_translation():
    points = stroke("normal")
    actual, stats = preprocess(points)
    shifted = [{**p, "x": p["x"] + 40, "y": p["y"] + 21, "t": p["t"] + 55} for p in points]
    expected, _ = preprocess(shifted)
    assert actual.shape == (STEPS, len(CHANNELS))
    assert stats["duration"] == points[-1]["t"]
    assert stats["turns"] >= 0 and len(stats["speed"]) == STEPS
    np.testing.assert_allclose(actual, expected, atol=1e-5)


def test_coarsened_timestamps_and_bad_input():
    points = stroke("normal")
    points[5]["t"] = points[4]["t"]
    values, _ = preprocess(points)
    assert np.isfinite(values).all()
    points[5]["t"] = 0
    with pytest.raises(ValueError, match="chronological"):
        preprocess(points)


def test_wired_mouse_serial_report_bounds():
    assert pointer_report(b'P,7,-5,1\r\n') == (7, -5, 1)
    assert pointer_report(b'P,0,0,0\n') == (0, 0, 0)
    assert pointer_report(b'P,128,0,0\n') is None
    assert pointer_report(b'P,0,0,3\n') is None
    assert pointer_report(b'M,0,0,0\n') is None


def test_augmentation_is_seeded_and_preserves_order():
    raw = stroke("distress")
    a = augment(raw, np.random.default_rng(10), 4., .02)
    b = augment(raw, np.random.default_rng(10), 4., .02)
    assert a == b and raw != a and len(raw) >= len(a)
    assert np.all(np.diff([p["t"] for p in a]) > 0)
    assert preprocess(a)[0].shape == (STEPS, len(CHANNELS))


def test_calibration_rejects_ineligible_and_distant_predictions():
    logits = np.array([[9., 0, -1.], [0, 9., -1.], [-1., 0, 9.]])
    calibration = calibrate(logits, np.array([.1,.13,.14]), np.array([0,1,2]), NAMES)
    _, _, valid = decisions(logits, np.array([.1,.13,.14]), NAMES, calibration)
    assert valid.tolist() == [True, True, False]
    _, _, valid = decisions(logits, np.array([9.,9.,9.]), NAMES, calibration)
    assert not valid.any()


def test_class_gate_denies_validation_overlap_without_disabling_other_class():
    logits = np.array([[9., 0., -1.], [0., 9., -1.], [9., 0., -1.]])
    distances = np.array([.12, .06, .08])
    calibration = calibrate(logits, distances, np.array([0, 1, 2]), NAMES)
    assert calibration['gates'][0] is None
    assert calibration['gates'][1] is not None
    assert decisions(logits, distances, NAMES, calibration)[2].tolist() == [False, True, False]


def test_dtw_returns_class_and_aligned_distance():
    examples = np.stack([preprocess(stroke(kind, i))[0] for kind in NAMES for i in range(3)])
    actual, distance = dtw_logits(examples[4], examples, np.repeat(np.arange(3),3), 3)
    assert actual.argmax() == 1
    assert distance == 0


def test_session_partition_excludes_challenges_and_preserves_originals():
    sessions = [{"id": name, "kind": name} for name in ("development", "validation", "test")]
    classes = [{"id": name, "name": name} for name in NAMES]
    rows = [{"id": f"{kind}-{session['id']}-{n}", "class_id": kind, "session_id": session["id"], "challenge": None}
            for session in sessions for kind in NAMES for n in range(2)]
    rows.append({"id": "unseen", "class_id": "invalid", "session_id": "development", "challenge": "volunteer"})
    _, train, val, test, challenges, protocol = partitions(rows, sessions, classes, 42)
    assert all(r["session_id"] == "development" for r in train)
    assert all(r["session_id"] == "validation" for r in val)
    assert all(r["session_id"] == "test" for r in test)
    assert challenges[0]["id"] == "unseen" and protocol["test_by_session"]


def test_imu_calibration_orientation_and_window():
    provider = MPU6050InputProvider()
    for i in range(105):
        frame = provider.push(IMUFrame(i*10, 0, 0, 1, 0, 0, 0))
    assert frame["pitch"] == frame["roll"] == 0
    for i in range(105, 145):
        frame = provider.push(IMUFrame(i*10, -.5, 0, .86, 0, 32, 0))
    assert frame["pitch"] > 5
    for i in range(145, 180):
        provider.push(IMUFrame(i*10, -.5, 0, .86, 0, 0, 0))
    assert provider.completed and len(provider.completed[0]) >= 30
