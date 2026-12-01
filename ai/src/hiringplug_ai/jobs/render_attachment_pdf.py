"""email.attachment_render_pdf: a Word (or RTF, ODT) file attached to an Outlook
email or draft as a PDF, so it can be previewed beside the email as Outlook
previews it; Go keeps it for the preview (email.attachment_pdf_rendered)."""

from __future__ import annotations

import base64
import logging
from typing import TYPE_CHECKING

from ..contracts import JobKind, OutlookAttachmentPdfRenderedJob, OutlookAttachmentRenderPdfJob
from ..queue import FollowUp
from .render_pdf import make_pdf

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py


def run(payload: OutlookAttachmentRenderPdfJob, deps: Deps) -> list[FollowUp]:
    data = deps.download(payload.downloadUrl, deps.max_download_bytes)
    pdf, error = make_pdf(data)
    log.info("attachment pdf rendered", extra={"preview_id": payload.previewId, "ok": pdf is not None})
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.email_attachment_pdf_rendered,
            payload=OutlookAttachmentPdfRenderedJob(
                previewId=payload.previewId,
                pdfBase64=base64.b64encode(pdf).decode("ascii") if pdf else None,
                error=error,
            ),
        )
    ]
