"""Original-first partitions and validation-only rejection calibration."""
import numpy as np
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support, roc_curve, auc
from .features import CHALLENGES, preprocess, stress_variants
from .store import recording_signature


def partitions(samples, sessions, classes, seed):
    roles = {session["id"]: session["kind"] for session in sessions}
    signatures = set()
    for row in samples:
        if "points" not in row:
            continue
        signature = recording_signature(row["points"])
        if signature in signatures:
            raise ValueError("Duplicate originals exist. Delete the duplicate recording before training.")
        signatures.add(signature)
    labels = [c["id"] for c in classes if any(r["class_id"] == c["id"] and not r["challenge"] for r in samples)]
    if not {"normal", "distress", "invalid"}.issubset(labels):
        raise ValueError("Record examples of all three built-in classes before training.")
    usable = [r for r in samples if not r["challenge"]]
    challenge = [r for r in samples if r["challenge"]]
    has_val = any(roles[r["session_id"]] == "validation" for r in usable)
    has_test = any(roles[r["session_id"]] == "test" for r in usable)
    rng = np.random.default_rng(seed)
    train, val, test = [], [], []
    for key in labels:
        items = sorted((r for r in usable if r["class_id"] == key), key=lambda r: r["id"])
        development = [r for r in items if roles[r["session_id"]] == "development"]
        rng.shuffle(development)
        val_items = [r for r in items if roles[r["session_id"]] == "validation"]
        test_items = [r for r in items if roles[r["session_id"]] == "test"]
        take = max(1, round(len(development) * .2))
        if not has_val:
            val_items, development = development[:take], development[take:]
        if not has_test:
            test_items, development = development[:take], development[take:]
        if len(development) < 2 or not val_items or not test_items:
            title = next(c["name"] for c in classes if c["id"] == key)
            raise ValueError(f"{title} needs ≥2 train, ≥1 validation and ≥1 test original. "
                             "Every used reserved partition must contain all trained classes.")
        train.extend(development)
        val.extend(val_items)
        test.extend(test_items)
    return labels, train, val, test, challenge, {"validation_by_session": has_val, "test_by_session": has_test}


def softmax(logits, temperature=1.):
    z = np.asarray(logits, dtype=np.float64) / temperature
    exponents = np.exp(z - z.max(axis=-1, keepdims=True))
    return exponents / exponents.sum(axis=-1, keepdims=True)


def calibrate_legacy(logits, distances, labels, roles):
    grid = np.geomspace(.25, 6., 47)
    temperature = min(grid, key=lambda t: -np.log(np.clip(
        softmax(logits, t)[np.arange(len(labels)), labels], 1e-12, 1)).mean())
    probs = softmax(logits, temperature)
    top, confidence = probs.argmax(1), probs.max(1)
    eligible = np.isin(top, np.flatnonzero(np.isin(roles, ("normal", "distress"))))
    positive = np.isin(labels, np.flatnonzero(np.isin(roles, ("normal", "distress"))))
    correct = top == labels
    candidates = [(.5, 0.)]
    thresholds = np.unique(np.r_[.5, .6, .7, .8, .9, .95, 1.001,
                                 np.maximum(.5, np.quantile(confidence, np.linspace(0, 1, 21)))])
    ceilings = np.unique(np.r_[0., np.quantile(distances, [.5, .75, .9, 1.]) * 1.15,
                               distances.max() * 1.5])
    candidates.extend((float(t), float(d)) for t in thresholds for d in ceilings)
    def cost(candidate):
        t, d = candidate
        granted = eligible & (confidence >= t) & (distances <= d)
        far = float(granted[~positive].mean()) if (~positive).any() else 0.
        frr = float((~granted | ~correct)[positive].mean()) if positive.any() else 1.
        return (3 * far + frr, far, frr, t, -d)
    threshold, distance_max = min(candidates, key=cost)
    return {"temperature": float(temperature), "threshold": threshold,
            "distance_max": distance_max, "validation_size": len(labels)}


def confidence_and_margin(probabilities):
    strongest = np.partition(probabilities, -2, axis=-1)[..., -2:]
    return strongest[..., 1], strongest[..., 1] - strongest[..., 0]


def calibrate(logits, distances, labels, roles, challenge=None):
    """Fit one operating point per grant class on validation examples only."""
    legacy = calibrate_legacy(logits, distances, labels, roles)
    temperature = legacy["temperature"]
    probabilities = softmax(logits, temperature)
    top = probabilities.argmax(1)
    confidence, margin = confidence_and_margin(probabilities)
    if challenge is None:
        challenge_logits = np.empty((0, len(roles)))
        challenge_distances = np.empty(0)
    else:
        challenge_logits, challenge_distances = challenge
    challenge_probs = softmax(challenge_logits, temperature)
    challenge_top = challenge_probs.argmax(1)
    challenge_confidence, challenge_margin = confidence_and_margin(challenge_probs)
    gates = [None] * len(roles)
    for index, role in enumerate(roles):
        if role == "invalid":
            continue
        genuine = labels == index
        correct = genuine & (top == index)
        if not correct.any():
            continue
        other = ~genuine & (top == index)
        matching_challenge = challenge_top == index
        local_distances = distances[correct]
        confidence_grid = np.unique(np.r_[.55, np.maximum(.55, np.quantile(confidence[correct], [.1, .3, .6, .9]))])
        margin_grid = np.unique(np.r_[.2, np.maximum(.2, np.quantile(margin[correct], [.1, .3, .6, .9]))])
        distance_grid = np.unique(np.r_[np.quantile(local_distances, [.5, .75, .9, 1.]), local_distances.max() * 1.20])
        best = (1., 0., 0., 0., 0.)
        for threshold in confidence_grid:
            for minimum_margin in margin_grid:
                for maximum_distance in distance_grid:
                    passes = (confidence >= threshold) & (margin >= minimum_margin) & (distances <= maximum_distance)
                    if (passes & other).any():
                        continue
                    accepted = int((passes & correct).sum())
                    if not accepted:
                        continue
                    stress_grants = matching_challenge & (challenge_confidence >= threshold) & (
                        challenge_margin >= minimum_margin) & (challenge_distances <= maximum_distance)
                    stress_rate = float(stress_grants.mean()) if len(stress_grants) else 0.
                    rejection = 1 - accepted / int(genuine.sum())
                    candidate = (rejection + .75 * stress_rate, rejection, threshold, minimum_margin, -maximum_distance)
                    if candidate < best:
                        best = candidate
                        gates[index] = {"threshold": float(threshold), "margin": float(minimum_margin),
                                        "distance_max": float(maximum_distance)}
    return {**legacy, "policy": "class_margin_v2", "gates": gates, "stress_validation_size": len(challenge_logits)}


def decisions(logits, distances, roles, calibration):
    probs = softmax(logits, calibration["temperature"])
    top = probs.argmax(-1)
    confidence = probs.max(-1)
    eligible = np.isin(np.asarray(roles)[top], ("normal", "distress"))
    if "gates" in calibration:
        _, margin = confidence_and_margin(probs)
        granted = np.zeros_like(eligible, dtype=bool)
        for index, gate in enumerate(calibration["gates"]):
            if gate is not None:
                granted |= (top == index) & (confidence >= gate["threshold"]) & (margin >= gate["margin"]) & (
                    distances <= gate["distance_max"])
        granted &= eligible
    else:
        granted = eligible & (confidence >= calibration["threshold"]) & (distances <= calibration["distance_max"])
    return probs, top, granted


def report(logits, distances, labels, roles, calibration):
    probs, top, granted = decisions(logits, distances, roles, calibration)
    expected = np.isin(np.asarray(roles)[labels], ("normal", "distress"))
    precision, recall, f1, support = precision_recall_fscore_support(
        labels, top, labels=np.arange(len(roles)), average=None, zero_division=0)
    bins = []
    confidence = probs.max(-1)
    correct = top == labels
    for lo, hi in zip(np.linspace(0, .9, 10), np.linspace(.1, 1., 10), strict=True):
        mask = (confidence >= lo) & (confidence < hi if hi < 1 else confidence <= hi)
        if mask.any():
            bins.append({"confidence": float(confidence[mask].mean()),
                         "accuracy": float(correct[mask].mean()), "count": int(mask.sum())})
    score = probs[:, np.isin(roles, ("normal", "distress"))].sum(1)
    fpr, tpr, _ = roc_curve(expected, score)
    frr = (~granted & expected).sum()
    misroutes = (granted & expected & ~correct).sum()
    return {
        "n": len(labels), "accuracy": float(correct.mean()), "macro_f1": float(f1.mean()),
        "far": float(granted[~expected].mean()), "frr": float(frr / expected.sum()),
        "misroutes": int(misroutes), "genuine": int(expected.sum()), "negative": int((~expected).sum()),
        "confusion": confusion_matrix(labels, top, labels=np.arange(len(roles))).tolist(),
        "classes": [{"precision": float(p), "recall": float(r), "f1": float(f), "n": int(n)}
                    for p, r, f, n in zip(precision, recall, f1, support, strict=True)],
        "roc": np.column_stack((fpr, tpr)).tolist(), "auc": float(auc(fpr, tpr)),
        "calibration": bins, "ece": sum(abs(b["accuracy"] - b["confidence"]) * b["count"] for b in bins) / len(labels),
    }


def robustness(predict, test, challenges, labels, roles, calibration, seed):
    rng = np.random.default_rng(seed + 31)
    summaries = {key: {"generated": 0, "recorded": 0, "denied": 0, "accepted": 0,
                       "generated_accepted": 0, "recorded_accepted": 0} for key in CHALLENGES}

    def check(key, points, source):
        try:
            feature, _ = preprocess(points)
            logits, distances, _ = predict(feature[None])
            _, _, grant = decisions(logits, distances, roles, calibration)
            accepted = bool(grant[0])
        except ValueError:
            accepted = False
        summaries[key][source] += 1
        summaries[key]["accepted" if accepted else "denied"] += 1
        summaries[key][source + "_accepted"] += int(accepted)

    for row in test:
        if roles[labels.index(row["class_id"])] in ("normal", "distress"):
            for key, variant in stress_variants(row["points"], rng).items():
                check(key, variant, "generated")
    for row in challenges:
        check(row["challenge"], row["points"], "recorded")
    return summaries


def validation_challenges(rows, labels, roles, seed):
    """Generate invalid probes from validation originals, keeping test originals isolated."""
    rng = np.random.default_rng(seed + 113)
    features = []
    for row in rows:
        if roles[labels.index(row["class_id"])] == "invalid":
            continue
        for kind, points in stress_variants(row["points"], rng).items():
            if kind not in ("random", "incomplete", "reversed"):
                continue
            try:
                features.append(preprocess(points)[0])
            except ValueError:
                continue
    return np.stack(features) if features else None
