"""jobadder.cv_extract and jobadder.cv_read: read a JobAdder archive person's
newest résumé before they are brought into HyPlug, the way every CV is read
(extract_text's reader, then parse_cv's rules and AI), and send what it says
back to Go, which compares it with JobAdder's fields."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from ..contracts import (
    ExtractionStatus,
    JobadderCvExtractedJob,
    JobadderCvExtractJob,
    JobadderCvReadDoneJob,
    JobadderCvReadJob,
    JobKind,
)
from ..extraction import extract
from ..queue import FollowUp
from . import parse_cv

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py


def run_extract(payload: JobadderCvExtractJob, deps: Deps) -> list[FollowUp]:
    data = deps.download(payload.downloadUrl, deps.max_download_bytes)
    result = extract(data, ocr=deps.ocr, limits=deps.limits)
    # Counts only: never the résumé's words.
    log.info(
        "archive resume read",
        extra={"person_id": payload.personId.root, "status": result.status, "pages": result.page_count},
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.jobadder_cv_extracted,
            payload=JobadderCvExtractedJob(
                personId=payload.personId,
                runKey=payload.runKey,
                status=ExtractionStatus(result.status),
                text=result.text,
                extractor=result.extractor,
                errorMessage=result.error,
            ),
        )
    ]


def run_read(payload: JobadderCvReadJob, deps: Deps) -> list[FollowUp]:
    got = parse_cv.read(payload, deps, {"person_id": payload.personId.root})
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.jobadder_cv_read_done,
            payload=JobadderCvReadDoneJob(
                personId=payload.personId,
                profile=got.profile,
                errorMessage=got.error,
                aiTokens=got.tokens,
                runKey=payload.runKey,  # unchanged: the reading's AI use counts once
                aiAnswers=got.ai.to_keep() if got.ai is not None else None,
                aiChecksSaved=got.saved,
            ),
        )
    ]
