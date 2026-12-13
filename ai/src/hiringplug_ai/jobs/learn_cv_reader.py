"""cv_reader.features and cv_reader.fit: the CV reader learning from corrections.

features: a batch of reviewed CVs (with the values their candidates hold
now) read with the rules, sent back as numbers only (learned/examples.py).
fit: every batch's numbers fitted into weights per field, checked on CVs
held out (learned/train.py), sent back for Go to keep for the whole server.
Never the AI; nothing here is paid. Logs say counts only.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from ..contracts import (
    CvReaderFeaturedJob,
    CvReaderFeaturesJob,
    CvReaderFieldFit,
    CvReaderFitByField,
    CvReaderFitJob,
    CvReaderFittedJob,
    CvReaderRow,
    CvReaderRowsByField,
    JobKind,
)
from ..learned.examples import rows_of
from ..learned.features import FEATURES, FIELDS, MAY_BE_NONE
from ..learned.train import Row, fit
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py


def run_features(payload: CvReaderFeaturesJob, deps: Deps) -> list[FollowUp]:
    rows: dict[str, list[CvReaderRow]] = {f: [] for f in FIELDS}
    unread = 0
    for example in payload.examples:
        try:
            found = rows_of(example)
        except Exception:  # a rule bug leaves this CV out, not the batch
            unread += 1
            log.warning("a training CV could not be read", exc_info=True, extra={"group": example.group})
            continue
        for field, field_rows in found.items():
            rows[field].extend(
                CvReaderRow(group=r.group, label=r.label, fixed=r.fixed, features=r.features)
                for r in field_rows
            )
    log.info(
        "training CVs read",
        extra={"batch": payload.batch, "cvs": len(payload.examples), "unread": unread},
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.cv_reader_featured,
            payload=CvReaderFeaturedJob(
                runId=payload.runId,
                batch=payload.batch,
                features=FEATURES,
                rows=CvReaderRowsByField(**{f: r for f, r in rows.items() if r}),
            ),
        )
    ]


def run_fit(payload: CvReaderFitJob, deps: Deps) -> list[FollowUp]:
    fits: dict[str, CvReaderFieldFit] = {}
    if payload.features == FEATURES:  # numbers for other clues cannot be fitted to these
        for field in FIELDS:
            given: list[CvReaderRow] = getattr(payload.rows, field) or []
            rows = [Row(r.group, r.label, r.fixed, list(r.features)) for r in given]
            done = fit(rows, may_be_none=field in MAY_BE_NONE)
            if done is None:
                continue
            fits[field] = CvReaderFieldFit(
                weights=done.weights,
                bias=done.bias,
                sureFrom=done.sure_from,
                examples=done.examples,
                heldOut=done.held_out,
                learnedRight=done.learned_right,
                fixedRight=done.fixed_right,
                use=done.use,
            )
    log.info(
        "cv reader fitted",
        extra={
            "fields": len(fits),
            "learned_right": sum(f.learnedRight for f in fits.values()),
            "fixed_right": sum(f.fixedRight for f in fits.values()),
        },
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.cv_reader_fitted,
            payload=CvReaderFittedJob(
                runId=payload.runId, features=FEATURES, fields=CvReaderFitByField(**fits)
            ),
        )
    ]
