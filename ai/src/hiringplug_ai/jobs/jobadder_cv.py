"""jobadder.cv_extract and jobadder.cv_read: read a JobAdder archive person's
newest résumé before they are brought into HyPlug, the way every CV is read
(extract_text's reader, then parse_cv's rules and AI), and send what it says
back to Go, which compares it with JobAdder's fields. The rules read them;
the paid AI only where an owner or admin gave it a budget (cv_budget)."""

from __future__ import annotations

import logging
import math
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
from . import cv_ai, cv_history, parse_cv

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py

# Characters a token, at the fewest: English and Malay take about four, a
# CV full of names, numbers and addresses less.
CHARS_A_TOKEN = 3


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
    if payload.useAi and payload.aiText and not _within_budget(payload, payload.aiText, deps):
        log.info("the AI's budget does not cover this resume", extra={"person_id": payload.personId.root})
        payload = payload.model_copy(update={"useAi": False})  # its kept answers still serve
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


def _within_budget(payload: JobadderCvReadJob, text: str, deps: Deps) -> bool:
    """Takes the most this reading can use from the archive's AI budget."""
    labels = [i.root for i in payload.industries or []]
    return deps.cv_budget(payload.personId.root, payload.runKey or "", most_tokens(text, labels))


def most_tokens(text: str, industries: list[str]) -> int:
    """The most reading a CV's text with the AI can use: both its questions
    (cv_history, cv_ai) and their longest answers."""
    asked = (
        len(cv_history.SYSTEM)
        + len(cv_history.prompt(text, industries))
        + len(cv_ai.FULL_SYSTEM)
        + min(len(text), cv_ai.MAX_CV_CHARS)
    )
    return math.ceil(asked / CHARS_A_TOKEN) + cv_history.MAX_ANSWER_TOKENS + cv_ai.MAX_ANSWER_TOKENS
