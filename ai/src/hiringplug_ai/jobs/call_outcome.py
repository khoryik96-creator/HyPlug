"""call_outcome.suggest and call_outcome.train (1.195.0): a call's outcome,
learned from the calls saved with one, with the meaning model on this server
(nothing is sent anywhere, no AI allowance used).

suggest reads a call's note being saved (salary, money and numbers taken out
by Go) as the meaning model's numbers; Go weighs them with the model learned.
train reads the calls Go gathered from the server's companies and learns a
small classifier (meaning/outcomes.py), checked on calls held out; only its
numbers go back. Never logs the words."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

import numpy as np

from ..contracts import (
    CallOutcome,
    CallOutcomeSuggestedJob,
    CallOutcomeSuggestJob,
    CallOutcomeTrainedJob,
    CallOutcomeTrainJob,
    JobKind,
    MeaningVector,
)
from ..meaning.model import DIMENSIONS, WEIGHTS, as_list
from ..meaning.outcomes import learn
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py
READ_AT_ONCE = 256  # calls read between keeping the job's claim (a few seconds each)


def run_suggest(payload: CallOutcomeSuggestJob, deps: Deps) -> list[FollowUp]:
    model = deps.meaning()
    vector = None
    if model is not None:
        vector = MeaningVector(as_list(model.embed([payload.text])[0]))
    log.info(
        "call outcome read", extra={"suggestion_id": payload.suggestionId.root, "read": vector is not None}
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.call_outcome_suggested,
            payload=CallOutcomeSuggestedJob(
                suggestionId=payload.suggestionId, model=WEIGHTS, unavailable=vector is None, vector=vector
            ),
        )
    ]


def run_train(payload: CallOutcomeTrainJob, deps: Deps) -> list[FollowUp]:
    model = deps.meaning()
    if model is None:
        log.warning("no meaning model on this worker; call outcomes not learned")
        return [_trained(payload, unavailable=True)]
    texts = [e.text for e in payload.examples]
    rows = []
    for start in range(0, len(texts), READ_AT_ONCE):
        deps.keep_alive()
        rows.append(model.embed(texts[start : start + READ_AT_ONCE]))
    x = np.vstack(rows) if rows else np.zeros((0, DIMENSIONS), dtype=np.float32)
    got = learn(x, [e.outcome.value for e in payload.examples]) if len(texts) >= payload.minimum else None
    if got is None:
        log.info("call outcomes not learned", extra={"batch": payload.batch, "calls": len(texts)})
        return [_trained(payload)]
    log.info(
        "call outcomes learned",
        extra={
            "batch": payload.batch,
            "calls": got.examples,
            "held_out": got.held_out,
            "accuracy": round(got.accuracy, 3),
            "baseline": round(got.baseline, 3),
            "outcomes": len(got.labels),
        },
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.call_outcome_trained,
            payload=CallOutcomeTrainedJob(
                batch=payload.batch,
                model=WEIGHTS,
                labels=[CallOutcome(label) for label in got.labels],
                weights=[MeaningVector(as_list(w)) for w in got.weights],
                bias=[round(float(b), 5) for b in got.bias],
                examples=got.examples,
                heldOut=got.held_out,
                accuracy=min(max(got.accuracy, 0.0), 1.0),
                baseline=min(max(got.baseline, 0.0), 1.0),
                unavailable=False,
            ),
        )
    ]


def _trained(payload: CallOutcomeTrainJob, *, unavailable: bool = False) -> FollowUp:
    """Nothing learned (too few calls, too few of each outcome, or no meaning model)."""
    return FollowUp(
        queue=RESULT_QUEUE,
        kind=JobKind.call_outcome_trained,
        payload=CallOutcomeTrainedJob(
            batch=payload.batch,
            model=WEIGHTS,
            labels=[],
            weights=[],
            bias=[],
            examples=len(payload.examples),
            heldOut=0,
            accuracy=0.0,
            baseline=0.0,
            unavailable=unavailable,
        ),
    )
