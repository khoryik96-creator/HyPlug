"""document.render_pdf: turn a formatted CV (.docx) into a PDF for Go to save.

A PDF is compared with its Word file before it is shown (pdf_check.py): where
LibreOffice left text out or hid it behind a box, a copy of the file it lays
out right is tried (docx_boxes.py), and a PDF that still leaves part of the
text out or hidden is refused, never shown as if it were the document."""

from __future__ import annotations

import base64
import io
import logging
import re
import tempfile
import zipfile
from pathlib import Path
from typing import TYPE_CHECKING

from .. import docx_boxes, office, pdf_check
from ..contracts import DocumentPdfRenderedJob, DocumentRenderPdfJob, JobKind
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py

# The share of a document's text a PDF may lack and still be shown: a little
# can be Word's own doing (text hidden by a style); a section is far more.
MOST_LOST = 0.05
# And the share behind a box, or below one it stands above: a formatted CV's
# table (name, position, company) is about 2 to 4 percent of it.
MOST_MISPLACED = 0.005
WRONG = (
    "The preview came out wrong (text missing or hidden), so it is not shown: "
    "download the Word file to see the document"
)


def make_pdf(data: bytes) -> tuple[bytes | None, str | None]:
    """A Word (or RTF, ODT) file as a PDF, or why it could not be made.
    Used for CVs and for job descriptions (jd.render_pdf)."""
    if not office.available():
        return None, "LibreOffice is not installed in the AI worker, so no PDF can be made"
    pdf = _convert(data)
    if pdf is None and (patched := _end_after_frame(data)) is not None:
        data, pdf = patched, _convert(patched)  # the Word file itself is kept as it was made
    if pdf is None or not pdf.startswith(b"%PDF-"):
        return None, "LibreOffice could not turn this document into a PDF"
    return _checked(data, pdf)


def _checked(data: bytes, pdf: bytes) -> tuple[bytes | None, str | None]:
    """The PDF when it says what the document says, else the one of a copy
    LibreOffice lays out right, or why none is shown."""
    source, wrong = data, pdf_check.compare(data, pdf)
    for clearance in (*docx_boxes.CLEARANCES, None):
        if wrong is None or not wrong.any():
            break
        if clearance is not None:
            copy = docx_boxes.clear_of_text(data, clearance)
        else:
            copy = docx_boxes.on_the_page(source, wrong.past)
        if copy is None or (again := _convert(copy)) is None:
            continue
        left = pdf_check.compare(data, again)
        if clearance is None and left is not None and not set(wrong.past) <= set(left.past):
            # Now that the box is at the foot, the text before it is no longer
            # just above it: it went to the next page, or had room where it was.
            continue
        if left is not None and (_refused(left), left) < (_refused(wrong), wrong):
            log.info("pdf made from a copy", extra={"clearance": clearance, "lost": round(wrong.lost, 3)})
            source, pdf, wrong = copy, again, left
    if wrong is not None and _refused(wrong):
        shares = {"lost": round(wrong.lost, 3), "misplaced": round(wrong.misplaced, 3)}
        log.warning("pdf refused, text left out or hidden", extra=shares)
        return None, WRONG
    return pdf, None


def _refused(wrong: pdf_check.Difference) -> bool:
    return wrong.lost > MOST_LOST or wrong.misplaced > MOST_MISPLACED


def run(payload: DocumentRenderPdfJob, deps: Deps) -> list[FollowUp]:
    data = deps.download(payload.downloadUrl, deps.max_download_bytes)
    pdf, error = make_pdf(data)
    log.info("pdf rendered", extra={"document_id": payload.documentId.root, "ok": pdf is not None})
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.document_pdf_rendered,
            payload=DocumentPdfRenderedJob(
                documentId=payload.documentId,
                pdfBase64=base64.b64encode(pdf).decode("ascii") if pdf else None,
                error=error,
                refused=error == WRONG,  # else a PDF made before stays
            ),
        )
    ]


def _convert(data: bytes) -> bytes | None:
    with tempfile.TemporaryDirectory(prefix="hp-pdf-") as tmp:
        # Named as what it is, as LibreOffice expects: an old Word .doc (an OLE
        # file), RTF, OpenDocument text, or a .docx.
        path = Path(tmp) / _office_name(data)
        path.write_bytes(data)
        return office.convert(path, Path(tmp), "pdf")


def _office_name(data: bytes) -> str:
    if data.startswith(b"\xd0\xcf\x11\xe0"):
        return "cv.doc"
    if data.startswith(b"{\\rtf"):
        return "cv.rtf"
    if data.startswith(b"PK") and b"application/vnd.oasis.opendocument.text" in data[:200]:
        return "cv.odt"
    return "cv.docx"


_LAST_PARAGRAPH = re.compile(
    rb"<w:p\b(?:(?!<w:p\b).)*?</w:p>\s*(?=<w:sectPr\b(?:(?!<w:sectPr\b).)*</w:body>)", re.S
)


def _end_after_frame(data: bytes) -> bytes | None:
    """A copy of a .docx whose last paragraph is a frame (CV Studio pins its
    closing terms to the foot of the page that way) with an empty paragraph
    after it: LibreOffice cannot open a document that ends on a frame, Word
    can. None when the document does not end like that."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zin:
            body = zin.read("word/document.xml")
            last = _LAST_PARAGRAPH.search(body)
            if last is None or b"<w:framePr" not in last.group(0):
                return None
            fixed = body[: last.end()] + b"<w:p/>" + body[last.end() :]
            out = io.BytesIO()
            with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
                for item in zin.infolist():
                    zout.writestr(
                        item, fixed if item.filename == "word/document.xml" else zin.read(item.filename)
                    )
            return out.getvalue()
    except (zipfile.BadZipFile, KeyError):
        return None
