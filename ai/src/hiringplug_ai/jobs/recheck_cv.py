"""document.recheck_cv: read a corrected CV again with the current rules, for hp cv-recheck.

The rules only (with the server's learned weights, as any reading), never
the AI (nothing is paid): what they read goes back to Go, which keeps it
beside the CV's own reading (unchanged) for hp cv-recheck to compare with
what the recruiter set. A rule bug sends back no reading.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from ..contracts import DocumentCvRecheckedJob, DocumentRecheckCvJob, JobKind
from ..learned.model import Learned
from ..parsing import parse_cv
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py


def run(payload: DocumentRecheckCvJob, deps: Deps) -> list[FollowUp]:
    try:
        profile = parse_cv(payload.text, file_name=payload.fileName, learned=Learned.of(payload.learned))
    except Exception:  # counted as not read; the CV's own reading is untouched
        log.warning("cv could not be re-read", exc_info=True, extra={"document_id": payload.documentId.root})
        profile = None
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.document_cv_rechecked,
            payload=DocumentCvRecheckedJob(
                documentId=payload.documentId, batchId=payload.batchId, profile=profile
            ),
        )
    ]
