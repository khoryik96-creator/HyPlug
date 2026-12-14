"""The learned scorer's weights, as each CV-reading job brings them (numbers only).

A logistic regression per field: for each value the reader could give, the
chance it is right is sigmoid(weights · features + bias). The reader takes
the likeliest (learned weights for a field are only sent when they did at
least as well as the fixed scores on CVs held out). Go sends the server's
current weights with every reading; the reader's name then says so
("rules@17+learned@3"), and a newer version reads no CV again by itself.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import numpy as np

from ..contracts import CvReaderModel, CvReaderWeights, CvReadingConfidence
from .features import FEATURES, FIELDS, NAMES

log = logging.getLogger(__name__)

NEVER_SURE = 2.0  # sureFrom for a field never sure enough to skip a check


def sigmoid(x: np.ndarray) -> np.ndarray:
    return np.asarray(1.0 / (1.0 + np.exp(-np.clip(x, -40.0, 40.0))))


@dataclass(frozen=True)
class FieldWeights:
    weights: np.ndarray
    bias: float
    sure_from: float = NEVER_SURE

    def chances(self, rows: list[list[float]]) -> np.ndarray:
        """How likely each value is right."""
        return sigmoid(np.asarray(rows, dtype=float) @ self.weights + self.bias)


@dataclass(frozen=True)
class Learned:
    version: int
    fields: dict[str, FieldWeights]

    @property
    def name(self) -> str:
        return f"learned@{self.version}"

    @classmethod
    def of(cls, payload: CvReaderModel | None) -> Learned | None:
        """The weights a job brought; None (the rules alone) when it brought
        none, or weights for another list of clues (an older or newer worker)."""
        if payload is None:
            return None
        if payload.features != FEATURES:
            log.warning("learned weights for other clues were not used", extra={"features": payload.features})
            return None
        fields: dict[str, FieldWeights] = {}
        for field in FIELDS:
            raw: CvReaderWeights | None = getattr(payload.fields, field)
            if raw is None:
                continue
            if len(raw.weights) != len(NAMES[field]):
                log.warning("learned weights of the wrong size were not used", extra={"field": field})
                continue
            fields[field] = FieldWeights(
                np.asarray(raw.weights, dtype=float), float(raw.bias), float(raw.sureFrom)
            )
        return cls(payload.version, fields) if fields else None

    def sure(self, confidence: CvReadingConfidence | None, fields: tuple[str, ...]) -> frozenset[str]:
        """Which of fields the weights are sure of in a reading (its confidence):
        the AI need not double-check them."""
        if confidence is None:
            return frozenset()
        return frozenset(
            f
            for f in fields
            if f in self.fields and (getattr(confidence, f) or 0.0) >= self.fields[f].sure_from
        )
