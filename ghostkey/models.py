"""Compact encoders with a common embedding and classification interface."""
import numpy as np
import torch
from torch import nn
from torch.nn.functional import normalize
from .features import CHANNELS, STEPS

MODELS = ("dtw", "mlp", "cnn", "gru", "transformer", "siamese")
ARCHITECTURES = {
    "dtw": ["64 × 16 input", "Path and speed", "Banded DTW", "3-neighbour weighted vote"],
    "mlp": ["64 × 16 input", "Flatten", "Dense 96 · GELU", "Dense 32", "Class scores"],
    "cnn": ["64 × 16 input", "Conv 32 · k5", "Conv 48 · k3", "4 temporal bins", "Dense 32", "Class scores"],
    "gru": ["64 × 16 input", "Bidirectional GRU · 32 × 2", "Dense 32", "Class scores"],
    "transformer": ["64 × 16 input", "Linear 32 + position", "2 encoder blocks · 4 heads", "Mean pooling", "Class scores"],
    "siamese": ["Shared CNN encoder", "Contrastive pair loss", "Unit embeddings", "Class prototype distances"],
}


class Neural(nn.Module):
    def __init__(self, kind, count):
        super().__init__()
        self.kind = kind
        width = len(CHANNELS)
        if kind == "mlp":
            self.encoder = nn.Sequential(nn.Flatten(), nn.Linear(STEPS * width, 96), nn.GELU(),
                                         nn.Dropout(.1), nn.Linear(96, 32))
        elif kind in ("cnn", "siamese"):
            self.encoder = nn.Sequential(nn.Conv1d(width, 32, 5, padding=2), nn.GELU(),
                                         nn.Conv1d(32, 48, 3, padding=1), nn.GELU(),
                                         nn.AvgPool1d(16), nn.Flatten(), nn.Linear(192, 32))
        elif kind == "gru":
            self.encoder = nn.GRU(width, 32, batch_first=True, bidirectional=True)
            self.projection = nn.Linear(64, 32)
        else:
            self.projection = nn.Linear(width, 32)
            self.position = nn.Parameter(torch.zeros(1, STEPS, 32))
            self.encoder = nn.TransformerEncoder(nn.TransformerEncoderLayer(
                32, 4, 64, dropout=.1, batch_first=True, norm_first=True), 2,
                enable_nested_tensor=False)
        self.head = nn.Linear(32, count) if kind != "siamese" else nn.Identity()

    def embed(self, x):
        if self.kind in ("cnn", "siamese"):
            value = self.encoder(x.transpose(1, 2))
        elif self.kind == "gru":
            _, hidden = self.encoder(x)
            value = self.projection(hidden.transpose(0, 1).flatten(1))
        elif self.kind == "transformer":
            value = self.encoder(self.projection(x) + self.position).mean(1)
        else:
            value = self.encoder(x)
        return normalize(value) if self.kind == "siamese" else value

    def forward(self, x):
        return self.head(self.embed(x))


def dtw_logits(query, examples, labels, classes):
    """Compute a narrow dynamic-programming band for all reference recordings."""
    dimensions = [0, 1, 6]
    weights = np.asarray([1., 1., .18], dtype=np.float32)
    costs = np.abs(query[None, :, None, dimensions] -
                   examples[:, None, :, :][..., dimensions]).dot(weights)
    size = len(query)
    d = np.full((len(examples), size + 1, size + 1), np.inf, dtype=np.float32)
    d[:, 0, 0] = 0
    for i in range(1, size + 1):
        for j in range(max(1, i - 9), min(size, i + 9) + 1):
            d[:, i, j] = costs[:, i-1, j-1] + np.minimum(
                np.minimum(d[:, i-1, j], d[:, i, j-1]), d[:, i-1, j-1])
    distances = d[:, -1, -1] / size
    nearest = np.argsort(distances, kind="stable")[:3]
    votes = np.full(classes, 1e-5, dtype=np.float64)
    np.add.at(votes, labels[nearest], 1 / np.maximum(distances[nearest], .005))
    return np.log(votes), float(distances[nearest[0]])
