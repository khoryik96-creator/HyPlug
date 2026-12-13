"""The call outcome model (1.195.0): a small classifier on the meaning
model's numbers, learned from the calls the server's companies saved with an
outcome (Interested, Call back...). Plain numpy: multinomial logistic
regression with a little L2, checked on a fifth of the calls held out before
it is learned again from all of them. Only its numbers go back to Go, which
weighs a new call's meaning with them (notes/domain_outcome_model.go)."""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

# An outcome with fewer calls than this is not learned (its calls are left out).
FEWEST_PER_OUTCOME = 8
HELD_OUT = 0.2  # the share of each outcome's calls held out to check the model
L2 = 0.05  # how much large weights cost (on numbers scaled to one spread)
STEPS = 300
RATE = 0.05
SEED = 7  # the same calls, the same split: a model learned again is comparable


@dataclass(frozen=True)
class Learned:
    labels: list[str]
    weights: np.ndarray  # (labels, dimensions): weighs the meaning model's numbers as they are
    bias: np.ndarray  # (labels,)
    examples: int  # the calls learned from
    held_out: int
    accuracy: float  # on the calls held out
    baseline: float  # always naming the most common outcome, on the same calls


def fit(x: np.ndarray, y: np.ndarray, classes: int) -> tuple[np.ndarray, np.ndarray]:
    """Weights and bias for x (rows of numbers) to tell y's classes apart
    (0..classes-1). Each number is scaled to one spread while learning, which
    learns faster; the weights returned take the numbers as they are."""
    mean = x.mean(axis=0)
    spread = x.std(axis=0) + 1e-6
    z = (x - mean) / spread
    n, d = z.shape
    target = np.eye(classes, dtype=np.float64)[y]
    w = np.zeros((classes, d))
    b = np.zeros(classes)
    # Adam on the whole set: a few thousand calls of 384 numbers take a second.
    mw, vw, mb, vb = np.zeros_like(w), np.zeros_like(w), np.zeros_like(b), np.zeros_like(b)
    for step in range(1, STEPS + 1):
        p = softmax(z @ w.T + b)
        g = (p - target) / n
        gw = g.T @ z + L2 * w
        gb = g.sum(axis=0)
        mw, vw = 0.9 * mw + 0.1 * gw, 0.999 * vw + 0.001 * gw**2
        mb, vb = 0.9 * mb + 0.1 * gb, 0.999 * vb + 0.001 * gb**2
        fix1, fix2 = 1 - 0.9**step, 1 - 0.999**step
        w -= RATE * (mw / fix1) / (np.sqrt(vw / fix2) + 1e-8)
        b -= RATE * (mb / fix1) / (np.sqrt(vb / fix2) + 1e-8)
    weights = w / spread
    return weights.astype(np.float32), (b - weights @ mean).astype(np.float32)


def softmax(scores: np.ndarray) -> np.ndarray:
    e = np.exp(scores - scores.max(axis=1, keepdims=True))
    out: np.ndarray = e / e.sum(axis=1, keepdims=True)
    return out


def predict(x: np.ndarray, weights: np.ndarray, bias: np.ndarray) -> np.ndarray:
    out: np.ndarray = (x @ weights.T + bias).argmax(axis=1)
    return out


def split(y: np.ndarray, classes: int) -> tuple[np.ndarray, np.ndarray]:
    """Which calls learn and which are held out: a fifth of each outcome's, at random (always the same)."""
    rng = np.random.default_rng(SEED)
    learn: list[int] = []
    held: list[int] = []
    for c in range(classes):
        rows = np.flatnonzero(y == c)
        rng.shuffle(rows)
        k = max(1, round(len(rows) * HELD_OUT))
        held.extend(rows[:k].tolist())
        learn.extend(rows[k:].tolist())
    return np.array(sorted(learn), dtype=np.int64), np.array(sorted(held), dtype=np.int64)


def learn(x: np.ndarray, outcomes: Sequence[str]) -> Learned | None:
    """The model learned from x (one row of meaning per call) and each call's
    outcome, checked on those held out; None when fewer than two outcomes
    have enough calls to learn from."""
    counts = Counter(outcomes)
    labels = sorted(o for o, n in counts.items() if n >= FEWEST_PER_OUTCOME)
    if len(labels) < 2:
        return None
    index = {o: i for i, o in enumerate(labels)}
    keep = np.array([o in index for o in outcomes], dtype=bool)
    x = x[keep].astype(np.float64)
    y = np.array([index[o] for o in outcomes if o in index], dtype=np.int64)
    learn_rows, held_rows = split(y, len(labels))
    w, b = fit(x[learn_rows], y[learn_rows], len(labels))
    right = predict(x[held_rows], w, b) == y[held_rows]
    common = np.bincount(y[learn_rows], minlength=len(labels)).argmax()
    baseline = float(np.mean(y[held_rows] == common))
    w, b = fit(x, y, len(labels))  # checked: now learned from every call
    return Learned(
        labels=labels,
        weights=w,
        bias=b,
        examples=len(y),
        held_out=len(held_rows),
        accuracy=float(np.mean(right)),
        baseline=baseline,
    )
