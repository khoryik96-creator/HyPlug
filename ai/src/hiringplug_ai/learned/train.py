"""Fitting the learned scorer: a logistic regression per field, in numpy.

Each row is a value the reader could give a field on one CV (its group),
as numbers (features.py), labelled whether it is what the candidate holds
now. One CV in five is held out (by its group, the same every time): the
weights are fitted on the others and checked on those, against the fixed
rules' choice. A field's weights are used only when they read the held-out
CVs at least as well as the fixed rules (`use`); Go uses the scorer only
when, over all fields, it reads them better and it was trained on enough
corrections. `sureFrom` is how likely a value must be for the AI's
double-check to be skipped: the lowest chance at which the held-out picks
were right 98 times in 100 or more (at least 30 of them); 2 (never) else.
A held-out CV whose right value is none of the reader's counts as a wrong
pick there: the weights still pick one of its values when it is read.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .model import NEVER_SURE, sigmoid

HOLD_OUT_EVERY = 5
L2 = 0.01  # keeps weights small where a clue is rare
STEPS = 30
SURE_PRECISION = 0.98
SURE_AT_LEAST = 30
SURE_STEPS = (0.8, 0.85, 0.9, 0.95, 0.97, 0.98, 0.99, 0.995)


@dataclass(frozen=True)
class Row:
    group: int
    label: bool
    fixed: bool
    features: list[float]


@dataclass(frozen=True)
class Fit:
    weights: list[float]
    bias: float
    sure_from: float
    examples: int
    held_out: int
    learned_right: int
    fixed_right: int

    @property
    def use(self) -> bool:
        return self.held_out > 0 and self.learned_right >= self.fixed_right


def held_out(group: int) -> bool:
    """One CV in five, the same each time (groups are numbered in order: mixed first)."""
    return (group * 2654435761) % 2**32 % HOLD_OUT_EVERY == 0


def fit_weights(x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, float]:
    """Newton's method on the log-loss with a small L2 penalty (not on the bias)."""
    n, d = x.shape
    a = np.hstack([x, np.ones((n, 1))])
    w = np.zeros(d + 1)
    penalty = np.full(d + 1, L2 * max(n, 1))
    penalty[-1] = 0.0
    for _ in range(STEPS):
        p = sigmoid(a @ w)
        gradient = a.T @ (p - y) + penalty * w
        hessian = (a * (p * (1 - p))[:, None]).T @ a + np.diag(penalty + 1e-9)
        step = np.linalg.solve(hessian, gradient)
        w -= step
        if np.abs(step).max() < 1e-7:
            break
    return w[:-1], float(w[-1])


def _groups(rows: list[Row]) -> dict[int, list[Row]]:
    out: dict[int, list[Row]] = {}
    for r in rows:
        out.setdefault(r.group, []).append(r)
    return out


def _sure_from(picks: list[tuple[float, bool]]) -> float:
    for t in SURE_STEPS:
        sure = [right for chance, right in picks if chance >= t]
        if len(sure) >= SURE_AT_LEAST and sum(sure) / len(sure) >= SURE_PRECISION:
            return t
    return NEVER_SURE


def fit(rows: list[Row], may_be_none: bool = False) -> Fit | None:
    """One field's weights, checked on the held-out CVs; None with nothing to learn from."""
    train = [r for r in rows if not held_out(r.group)]
    if not train or len({r.label for r in train}) < 2:
        return None
    x = np.asarray([r.features for r in train], dtype=float)
    y = np.asarray([float(r.label) for r in train])
    weights, bias = fit_weights(x, y)
    checked = learned_right = fixed_right = 0
    picks: list[tuple[float, bool]] = []
    for group in _groups([r for r in rows if held_out(r.group)]).values():
        truth = any(r.label for r in group)
        chances = sigmoid(np.asarray([r.features for r in group]) @ weights + bias)
        best = int(chances.argmax())
        if not truth and not may_be_none:
            # The right value is none of the reader's: neither the rules nor the
            # weights could read it, so neither is counted. But the weights still
            # pick one, wrong, and the AI's double-check (which can find a value
            # the rules missed) must not be skipped for a pick that often wrong.
            picks.append((float(chances[best]), False))
            continue
        checked += 1
        if may_be_none and chances[best] < 0.5:
            learned_right += int(not truth)
        else:
            right = group[best].label
            learned_right += int(right)
            picks.append((float(chances[best]), right))
        fixed = next((r for r in group if r.fixed), None)
        fixed_right += int(fixed.label) if fixed else int(not truth)
    return Fit(
        weights=[round(float(v), 6) for v in weights],
        bias=round(bias, 6),
        sure_from=_sure_from(picks),
        examples=len({r.group for r in train}),
        held_out=checked,
        learned_right=learned_right,
        fixed_right=fixed_right,
    )
