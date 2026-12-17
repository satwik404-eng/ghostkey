"""Reproducible local experimentation and portable, data-only checkpoints."""
from dataclasses import dataclass, replace
from pathlib import Path
import copy
import logging
import math
import os
import platform
import random
import re
import subprocess
from time import monotonic, perf_counter

import numpy as np
import optuna
import psutil
from sklearn.decomposition import PCA
import torch
from torch import nn
from torch.nn import functional as F
from torch.utils.tensorboard import SummaryWriter

from .evaluation import calibrate, decisions, partitions, report, robustness, validation_challenges
from .features import VERSION, augment, preprocess, stress_variants
from .models import MODELS, Neural, dtw_logits

LOG = logging.getLogger(__name__)
_MPS_UTIL = (0., None)


@dataclass
class Settings:
    epochs: int = 25
    batch: int = 24
    lr: float = .001
    seed: int = 42
    augmentations: int = 1
    rotation: float = 0.
    distortion: float = 0.
    trials: int = 0
    restarts: int = 1
    device: str = "auto"


def device_info(requested="auto"):
    options = []
    if torch.cuda.is_available():
        options.append("cuda")
    if torch.backends.mps.is_available():
        options.append("mps")
    options.append("cpu")
    device = options[0] if requested == "auto" else requested
    if device not in options:
        raise ValueError(f"{device.upper()} is unavailable. Available: {', '.join(options)}.")
    if device == "cuda":
        name = torch.cuda.get_device_name(0)
    elif device == "mps":
        name = torch.backends.mps.get_name() if hasattr(torch.backends.mps, "get_name") else "Apple Metal GPU"
    else:
        name = "CPU"
    return {"backend": device, "name": name, "available": options, "torch": str(torch.__version__)}


def mps_utilisation():
    global _MPS_UTIL
    tick = monotonic()
    if tick - _MPS_UTIL[0] < 1.5:
        return _MPS_UTIL[1]
    value = None
    if platform.system() == "Darwin":
        try:
            output = subprocess.run(["/usr/sbin/ioreg", "-r", "-c", "AGXAccelerator", "-d", "1", "-l", "-w", "0"],
                                    capture_output=True, text=True, timeout=.5, check=True).stdout
            match = re.search(r'"Device Utilization %"\s*=\s*(\d+)', output)
            if match:
                value = min(100, int(match[1]))
        except (OSError, subprocess.SubprocessError):
            LOG.debug("Metal device utilisation unavailable", exc_info=True)
    _MPS_UTIL = (tick, value)
    return value


def telemetry(device):
    gpu_bytes = driver_bytes = utilisation = None
    if device == "mps":
        gpu_bytes = torch.mps.current_allocated_memory()
        driver_bytes = torch.mps.driver_allocated_memory()
        utilisation = mps_utilisation()
    elif device == "cuda":
        gpu_bytes = torch.cuda.memory_allocated()
        driver_bytes = torch.cuda.memory_reserved()
        try:
            utilisation = torch.cuda.utilization()
        except Exception:
            LOG.debug("CUDA utilisation unavailable", exc_info=True)
    return {"gpu_bytes": gpu_bytes, "driver_bytes": driver_bytes, "gpu_util": utilisation,
            "rss_bytes": psutil.Process().memory_info().rss}


def seed_all(seed):
    random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)
        torch.backends.cudnn.benchmark = False


def make_training(rows, labels, config):
    rng = np.random.default_rng(config.seed)
    original, original_labels = packed(rows, labels)
    dimension_weights = np.asarray([2, 2, 1, 1, .2, .2, 1, .1, .1, 0, 0, .3, .1, .4, 1, 1], dtype=np.float32)
    reference = original * dimension_weights
    values, targets = [], []
    for index, (row, label) in enumerate(zip(rows, original_labels, strict=True)):
        values.append(original[index])
        targets.append(label)
        other_classes = reference[original_labels != label]
        for _ in range(config.augmentations):
            changed = augment(row["points"], rng, config.rotation, config.distortion)
            try:
                feature = preprocess(changed)[0]
            except ValueError:
                continue
            weighted = feature * dimension_weights
            own = np.linalg.norm(weighted - reference[index])
            competing = np.linalg.norm(other_classes - weighted, axis=(1, 2)).min()
            if own < .7 * competing:
                values.append(feature)
                targets.append(label)
    return np.stack(values), np.asarray(targets, dtype=np.int64)


def packed(rows, labels):
    return np.asarray([r["features"] for r in rows], dtype=np.float32), np.asarray(
        [labels.index(r["class_id"]) for r in rows], dtype=np.int64)


def training_negatives(rows, original, targets, labels, roles, seed):
    """Add guarded, balanced negatives from training originals only."""
    genuine = np.isin(np.asarray(roles)[targets], ("normal", "distress"))
    trajectories = original[genuine, :, :2]
    separation = np.linalg.norm(trajectories[:, None] - trajectories[None, :], axis=(2, 3))
    separated = (targets[genuine, None] == targets[None, genuine]) & ~np.eye(len(trajectories), dtype=bool)
    nearest_genuine = np.where(separated, separation, np.inf).min(axis=1)
    guard = max(.25, float(np.quantile(nearest_genuine, .75)))
    rng = np.random.default_rng(seed + 107)
    limit = int(np.count_nonzero(targets == labels.index("invalid")))
    names = ("random", "incomplete", "reversed")
    buckets = {kind: [] for kind in names}
    for index in rng.permutation(np.flatnonzero(genuine)):
        variants = stress_variants(rows[index]["points"], rng)
        for kind in names:
            if len(buckets[kind]) >= limit:
                continue
            try:
                feature, _ = preprocess(variants[kind])
            except ValueError:
                continue
            distance = np.linalg.norm(trajectories - feature[:, :2], axis=(1, 2)).min()
            if distance > guard:
                buckets[kind].append(feature)
        if all(len(bucket) >= limit for bucket in buckets.values()):
            break
    return [feature for bucket in buckets.values() for feature in bucket]


def prototypes(e, labels, classes):
    return torch.stack([e[labels == i].mean(0) for i in range(classes)])


def contrastive_step(embedding, pair_labels):
    # Both sides share the encoder. Select balanced pairs within the stream.
    distances = (embedding[0::2] - embedding[1::2]).norm(dim=1)
    same = pair_labels[0::2] == pair_labels[1::2]
    return torch.where(same, distances.square(), F.relu(1 - distances).square()).mean()


def pair_order(labels, rng):
    result = []
    for i in rng.permutation(len(labels)):
        same = rng.random() < .5
        matches = np.flatnonzero((labels == labels[i]) & (np.arange(len(labels)) != i) if same
                                 else labels != labels[i])
        result.extend((i, int(rng.choice(matches))))
    return result


def forward_eval(net, x, y, prototype):
    embedding = net.embed(x)
    output = -torch.cdist(embedding, prototype) * 8 if net.kind == "siamese" else net.head(embedding)
    return F.cross_entropy(output, y), (output.argmax(1) == y).float().mean()


def fit_neural(kind, count, x, y, vx, vy, device, cfg, emit, folder, lr, epochs, trial=None):
    seed_all(cfg.seed)
    rng = np.random.default_rng(cfg.seed)
    net = Neural(kind, count).to(device)
    optimizer = torch.optim.AdamW(net.parameters(), lr=lr, weight_decay=.01)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, epochs, eta_min=lr * .08)
    amp = device == "cuda"
    scaler = torch.amp.GradScaler("cuda", enabled=amp)
    xt, yt, vxt, vyt = [torch.as_tensor(t, device=device) for t in (x, y, vx, vy)]
    parameters = sum(p.numel() for p in net.parameters())
    start = perf_counter()
    best_loss, best_acc, stale = math.inf, 0., 0
    best_state = None
    writer = SummaryWriter(str(folder)) if folder else None
    history = []
    try:
        for epoch in range(1, epochs + 1):
            net.train()
            training_start = perf_counter()
            indices = pair_order(y, rng) if kind == "siamese" else rng.permutation(len(x))
            batch = cfg.batch if kind != "siamese" else max(2, cfg.batch // 2 * 2)
            batch_losses = []
            for offset in range(0, len(indices), batch):
                ix = indices[offset:offset + batch]
                optimizer.zero_grad(set_to_none=True)
                with torch.autocast("cuda", enabled=amp):
                    if kind == "siamese":
                        loss = contrastive_step(net.embed(xt[ix]).float(), yt[ix])
                    else:
                        loss = F.cross_entropy(net(xt[ix]), yt[ix])
                scaler.scale(loss).backward()
                scaler.unscale_(optimizer)
                nn.utils.clip_grad_norm_(net.parameters(), 1.0)
                scaler.step(optimizer)
                scaler.update()
                batch_losses.append(loss.detach())
            net.eval()
            with torch.no_grad():
                prototype = prototypes(net.embed(xt), yt, count) if kind == "siamese" else None
                train_loss, ta = forward_eval(net, xt, yt, prototype)
                vl, va = forward_eval(net, vxt, vyt, prototype)
                training_loss = float(torch.stack(batch_losses).mean()) if kind == "siamese" else float(train_loss)
                val_loss, val_acc = float(vl), float(va)
            step = {"model": kind, "epoch": epoch, "epochs": epochs, "loss": training_loss,
                    "validation_loss": val_loss, "accuracy": float(ta), "validation_accuracy": val_acc,
                    "lr": optimizer.param_groups[0]["lr"], "elapsed": perf_counter() - start,
                    "samples_per_second": len(indices) / (perf_counter() - training_start),
                    "parameters": parameters, "backend": device, "amp": amp, **telemetry(device)}
            history.append(step)
            if writer:
                for key, value in step.items():
                    if isinstance(value, (int, float)):
                        writer.add_scalar(key, value, epoch)
            if emit:
                emit(step)
            schedule.step()
            if not math.isfinite(val_loss):
                raise ValueError(f"{kind} produced non-finite loss.")
            if val_loss < best_loss - 1e-5:
                best_loss, best_acc, stale = val_loss, val_acc, 0
                best_state = {k: v.detach().cpu().clone() for k, v in net.state_dict().items()}
            else:
                stale += 1
            if trial is not None:
                trial.report(val_loss, epoch)
                if trial.should_prune():
                    raise optuna.TrialPruned()
            if stale >= 7:
                break
    finally:
        if writer:
            writer.close()
    net.cpu()
    net.load_state_dict(best_state)
    return net.eval(), best_acc, best_loss, history


class Predictor:
    def __init__(self, artifact):
        self.artifact = artifact
        self.kind = artifact["kind"]
        self.labels = artifact["labels"]
        self.roles = artifact["roles"]
        self.calibration = artifact["calibration"]
        if self.kind != "dtw":
            self.net = Neural(self.kind, len(self.labels))
            self.net.load_state_dict(artifact["weights"])
            self.net.eval()

    @torch.inference_mode()
    def __call__(self, x):
        if self.kind == "dtw":
            vectors = [dtw_logits(i, self.artifact["reference"].numpy(),
                                  self.artifact["reference_labels"].numpy(), len(self.labels)) for i in x]
            return np.stack([v[0] for v in vectors]), np.asarray([v[1] for v in vectors]), x[:, :, :2].reshape(len(x), -1)
        scaled = (torch.as_tensor(x, dtype=torch.float32) - self.artifact["mean"]) / self.artifact["std"]
        embedding = self.net.embed(scaled)
        distances = torch.cdist(embedding, self.artifact["prototypes"])
        out = -distances * 8 if self.kind == "siamese" else self.net.head(embedding)
        return out.numpy(), distances.gather(1, out.argmax(1, keepdim=True)).ravel().numpy(), embedding.numpy()

    def authenticate(self, points):
        start = perf_counter()
        x, _ = preprocess(points)
        logits, distance, _ = self(x[None])
        probabilities, labels, granted = decisions(logits, distance, self.roles, self.calibration)
        index = int(labels[0])
        return {"granted": bool(granted[0]), "prediction": self.labels[index], "role": self.roles[index],
                "scores": dict(zip(self.labels, probabilities[0].tolist(), strict=True)),
                "distance": float(distance[0]), "confidence": float(probabilities[0, index]),
                "latency_ms": 1000 * (perf_counter() - start)}


def reload_model(path):
    artifact = torch.load(path, map_location="cpu", weights_only=True)
    if artifact["feature_version"] != VERSION:
        raise ValueError("Checkpoint feature version is incompatible.")
    return Predictor(artifact)


def validate_candidate(artifact, features, targets, challenge):
    predictor = Predictor(artifact)
    logits, distances, _ = predictor(features)
    probes = predictor(challenge)[:2] if challenge is not None else None
    roles = predictor.roles
    calibration = calibrate(logits, distances, targets, roles, probes)
    metrics = report(logits, distances, targets, roles, calibration)
    _, predicted, granted = decisions(logits, distances, roles, calibration)
    class_rejection = []
    for index, role in enumerate(roles):
        if role in ("normal", "distress"):
            relevant = targets == index
            class_rejection.append(float((~granted[relevant] | (predicted[relevant] != index)).mean()))
    return calibration, {
        **{key: metrics[key] for key in ("far", "frr", "accuracy", "macro_f1", "misroutes")},
        "worst_grant_rejection": max(class_rejection),
        "stress_far": float(decisions(*probes, roles, calibration)[2].mean()) if probes else 0.,
    }


def validation_rank(metrics):
    return (metrics["far"], metrics["misroutes"],
            metrics["worst_grant_rejection"] + .75 * metrics["stress_far"],
            metrics["frr"], metrics["stress_far"], -metrics["macro_f1"])


@torch.inference_mode()
def projection(predictor, tr, test, tr_y, te_y, ids):
    _, _, te_e = predictor(test)
    _, _, tr_e = predictor(tr)
    pca = PCA(n_components=2, random_state=0).fit(tr_e)
    train_xy, test_xy = pca.transform(tr_e), pca.transform(te_e)
    all_xy = np.vstack((train_xy, test_xy))
    low, high = all_xy.min(0), all_xy.max(0)
    margin = np.maximum(high - low, 1e-3) * .12
    low, high = low - margin, high + margin
    side = 28
    xx, yy = np.meshgrid(np.linspace(low[0], high[0], side), np.linspace(low[1], high[1], side))
    grid = np.column_stack((xx.ravel(), yy.ravel()))
    if predictor.kind == "dtw":
        proto = np.stack([train_xy[tr_y == i].mean(0) for i in range(len(predictor.labels))])
        region = np.argmin(np.linalg.norm(grid[:, None] - proto[None], axis=-1), axis=1)
        method = "Projected nearest centroid proxy (DTW decisions differ)"
    else:
        embedded = torch.as_tensor(pca.inverse_transform(grid), dtype=torch.float32)
        if predictor.kind == "siamese":
            embedded = F.normalize(embedded)
        dist = torch.cdist(embedded, predictor.artifact["prototypes"])
        logits = -8 * dist if predictor.kind == "siamese" else predictor.net.head(embedded)
        selected = logits.argmax(1)
        _, region, granted = decisions(logits.numpy(), dist.gather(1, selected[:, None]).ravel().numpy(),
                                      predictor.roles, predictor.calibration)
        region = np.where(granted, region, -1)
        method = "Calibrated decisions on the inverse PCA plane"
    return {"train": np.column_stack((train_xy, tr_y)).tolist(),
            "test": np.column_stack((test_xy, te_y)).tolist(), "test_ids": ids,
            "variance": np.nan_to_num(pca.explained_variance_ratio_, nan=0.).tolist(), "method": method,
            "side": side, "bounds": [low.tolist(), high.tolist()],
            "regions": region.reshape(side, side).tolist()}


@torch.inference_mode()
def loss_plane(predictor, x, y, seed):
    if predictor.kind == "dtw":
        return None
    net = copy.deepcopy(predictor.net)
    base = [p.clone() for p in net.parameters()]
    generator = torch.Generator().manual_seed(seed + 313)
    directions = [[F.normalize(torch.randn(p.shape, generator=generator).flatten(), dim=0).reshape(p.shape)
                   * p.norm().clamp_min(.05) for p in base] for _ in range(2)]
    values = np.linspace(-.25, .25, 7)
    scaled = (torch.from_numpy(x) - predictor.artifact["mean"]) / predictor.artifact["std"]
    targets = torch.from_numpy(y)
    if predictor.kind == "siamese":
        pairs = pair_order(y, np.random.default_rng(seed + 314))
        scaled, targets = scaled[pairs], targets[pairs]
        label = "Training pair contrastive loss"
    else:
        label = "Training cross entropy"
    surface = []
    for a in values:
        row = []
        for b in values:
            for param, origin, da, db in zip(net.parameters(), base, *directions, strict=True):
                param.copy_(origin + a * da + b * db)
            output = net(scaled)
            loss = contrastive_step(output, targets) if predictor.kind == "siamese" else F.cross_entropy(output, targets)
            row.append(float(loss))
        surface.append(row)
    return {"axis": values.tolist(), "loss": surface,
            "method": f"{label} on originals along two seeded parameter directions"}


def experiment(run, samples, sessions, classes, store_path, config, emit):
    torch.set_num_threads(min(4, max(1, os.cpu_count() or 1)))
    labels, train, val, test, challenges, split = partitions(samples, sessions, classes, config.seed)
    roles = [next(c["role"] for c in classes if c["id"] == label) for label in labels]
    names = [next(c["name"] for c in classes if c["id"] == label) for label in labels]
    x, y = make_training(train, labels, config)
    tx, ty = packed(train, labels)
    augmented = len(x) - len(tx)
    negatives = training_negatives(train, tx, ty, labels, roles, config.seed)
    if negatives:
        x = np.concatenate((x, np.stack(negatives)))
        y = np.concatenate((y, np.full(len(negatives), labels.index("invalid"), dtype=np.int64)))
    vx, vy = packed(val, labels)
    ex, ey = packed(test, labels)
    probe_features = validation_challenges(val, labels, roles, config.seed)
    mean = torch.from_numpy(x.mean((0, 1)))
    std = torch.from_numpy(x.std((0, 1)).clip(.03))
    sx, sv = (x - mean.numpy()) / std.numpy(), (vx - mean.numpy()) / std.numpy()
    config_device = device_info(config.device)["backend"]
    folder = Path(store_path) / "runs" / run["id"]
    folder.mkdir(parents=True, exist_ok=True)
    results = []
    for kind in run["selected"]:
        emit({"phase": "fit", "model": kind, "backend": "cpu" if kind == "dtw" else config_device})
        start = perf_counter()
        artifact = {"kind": kind, "labels": labels, "roles": roles, "feature_version": VERSION, "calibration": {}}
        history, tuning, restart_results = [], None, []
        backend = "cpu" if kind == "dtw" else config_device
        if kind == "dtw":
            reference_indices = np.concatenate([np.flatnonzero(ty == i)[:128] for i in range(len(labels))])
            artifact.update(reference=torch.from_numpy(tx[reference_indices]),
                            reference_labels=torch.from_numpy(ty[reference_indices]))
            count, active_lr = 0, None
            artifact["calibration"], validation_report = validate_candidate(artifact, vx, vy, probe_features)
        else:
            active_lr = config.lr
            if config.trials:
                def objective(trial):
                    lr = trial.suggest_float("lr", config.lr / 4, config.lr * 4, log=True)
                    return fit_neural(kind, len(labels), sx, y, sv, vy, backend, config, None,
                                      None, lr, min(config.epochs, 12), trial)[2]
                study = optuna.create_study(sampler=optuna.samplers.TPESampler(seed=config.seed),
                                            direction="minimize")
                study.optimize(objective, n_trials=config.trials)
                active_lr = study.best_params["lr"]
                tuning = {"best_lr": active_lr, "validation_loss": study.best_value, "trials": config.trials}
            best_rank = None
            for index in range(config.restarts):
                start_config = replace(config, seed=config.seed + index)
                progress = {"restart": index + 1, "restarts": config.restarts}
                emit({"phase": "fit", "model": kind, "backend": backend, **progress})
                log_dir = folder / kind / f"restart-{index + 1}"
                net, _, val_loss, start_history = fit_neural(
                    kind, len(labels), sx, y, sv, vy, backend, start_config,
                    lambda step: emit({"phase": "epoch", **progress, **step}),
                    log_dir, active_lr, config.epochs)
                with torch.inference_mode():
                    proto = prototypes(net.embed(torch.from_numpy(sx)), torch.from_numpy(y), len(labels))
                candidate = {**artifact, "weights": net.state_dict(), "prototypes": proto, "mean": mean, "std": std}
                candidate["calibration"], metrics = validate_candidate(candidate, vx, vy, probe_features)
                rank = (*validation_rank(metrics), val_loss)
                restart_results.append({"seed": start_config.seed, "validation_loss": val_loss, **metrics})
                if best_rank is None or rank < best_rank:
                    artifact, validation_report, history = candidate, metrics, start_history
                    best_rank = rank
                    selected_restart = index + 1
            count = sum(p.numel() for p in net.parameters())
        predictor = Predictor(artifact)
        emit({"phase": "evaluation", "model": kind})
        output, distance, _ = predictor(ex)
        metrics = report(output, distance, ey, roles, predictor.calibration)
        legacy_gate = {key: artifact["calibration"][key] for key in ("temperature", "threshold", "distance_max")}
        legacy_metrics = report(output, distance, ey, roles, legacy_gate)
        timings = []
        for i in range(min(32, len(test))):
            timings.append(predictor.authenticate(test[i]["points"])["latency_ms"])
        selection_timings = [predictor.authenticate(row["points"])["latency_ms"] for row in val[:32]]
        path = folder / f"{kind}.pt"
        torch.save(artifact, path.with_suffix(".tmp"))
        path.with_suffix(".tmp").replace(path)
        checked = reload_model(path)(ex[:1])[0]
        np.testing.assert_allclose(checked, output[:1], rtol=1e-4, atol=1e-5)
        results.append({"model": kind, "parameters": count, "bytes": path.stat().st_size,
                        "backend": backend, "latency_ms": float(np.median(timings)),
                        "selection_latency_ms": float(np.median(selection_timings)),
                        "p95_ms": float(np.quantile(timings, .95)), "seconds": perf_counter() - start,
                        "metrics": metrics,
                        "legacy_metrics": {key: legacy_metrics[key] for key in ("far", "frr", "misroutes")},
                        "validation": validation_report,
                        "restarts": restart_results, "selected_restart": selected_restart if restart_results else None,
                        "calibration": artifact["calibration"], "history": history,
                        "embedding": projection(predictor, tx, ex, ty, ey, [r["id"] for r in test]),
                        "landscape": loss_plane(predictor, tx, ty, config.seed),
                        "robustness": robustness(predictor, test, challenges, labels, roles, predictor.calibration, config.seed),
                        "tuning": tuning, "learning_rate": active_lr})
        emit({"phase": "model_complete", "model": kind, "completed": len(results)})
    ranking = sorted(results, key=lambda r: (*validation_rank(r["validation"]),
                                             r["selection_latency_ms"], r["bytes"]))
    return {"labels": labels, "names": names, "models": results, "recommended": ranking[0]["model"],
            "split": {**split, "train": [r["id"] for r in train], "validation": [r["id"] for r in val],
                      "test": [r["id"] for r in test], "augmented_train": augmented,
                      "training_negatives": len(negatives),
                      "discarded_augmentations": len(tx) * config.augmentations - augmented,
                      "challenge": [r["id"] for r in challenges]}}
