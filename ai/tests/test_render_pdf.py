"""document.render_pdf: formatted CVs as PDFs, with real LibreOffice."""

from __future__ import annotations

import base64
import io
from collections.abc import Callable
from pathlib import Path

import docx
import pytest

from hiringplug_ai import fonts, office
from hiringplug_ai.contracts import (
    DocumentPdfRenderedJob,
    DocumentRenderPdfJob,
    JdPdfRenderedJob,
    JdRenderPdfJob,
    JobKind,
    OutlookAttachmentPdfRenderedJob,
    OutlookAttachmentRenderPdfJob,
)
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, render_attachment_pdf, render_jd_pdf, render_pdf

DOC_ID = "doc_01jbz6w0m0k8q9x2r3s4t5v6w7"


def a_docx() -> bytes:
    d = docx.Document()
    d.add_heading("Siti Aisyah", level=1)
    d.add_paragraph("Senior Accountant")
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def deps_for(data: bytes) -> Deps:
    return Deps(
        download=lambda _url, _max: data, ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=10_000_000
    )


def payload() -> DocumentRenderPdfJob:
    return DocumentRenderPdfJob.model_validate(
        {"documentId": DOC_ID, "downloadUrl": "http://api.test/internal/files/x?sig=1"}
    )


def test_a_formatted_cv_becomes_a_pdf() -> None:
    assert office.available(), "LibreOffice is needed to make PDFs (see AGENTS.md)"
    [follow_up] = render_pdf.run(payload(), deps_for(a_docx()))
    assert follow_up.queue == "core"
    assert follow_up.kind == JobKind.document_pdf_rendered
    result = follow_up.payload
    assert isinstance(result, DocumentPdfRenderedJob)
    assert result.error is None
    assert result.pdfBase64 is not None
    assert base64.b64decode(result.pdfBase64).startswith(b"%PDF-")


def test_a_formatted_cv_pdf_is_drawn_in_look_alikes_of_its_word_fonts() -> None:
    """Each font the CV templates use is drawn in one with the same letter
    widths, so the PDF breaks its lines where Word does (not in DejaVu)."""
    assert office.available(), "LibreOffice is needed to make PDFs (see AGENTS.md)"
    pdf, error = render_pdf.make_pdf(fonts.sample())
    assert pdf is not None, error
    drawn = fonts.pdf_fonts(pdf)
    for font, alike in fonts.LOOK_ALIKES.items():
        assert alike in drawn, f"{font} is not drawn in {alike} (see AGENTS.md): {sorted(drawn)}"
    assert not any(name.startswith("DejaVu") for name in drawn), sorted(drawn)
    assert fonts.missing() == []


def test_an_old_word_doc_becomes_a_pdf_too() -> None:
    """CVs sent as old Word .doc files are previewed as well."""
    data = (Path(__file__).parent / "fixtures" / "old-word.doc").read_bytes()
    [follow_up] = render_pdf.run(payload(), deps_for(data))
    result = follow_up.payload
    assert isinstance(result, DocumentPdfRenderedJob)
    assert result.error is None
    assert result.pdfBase64 is not None
    assert base64.b64decode(result.pdfBase64).startswith(b"%PDF-")


def test_a_cv_studio_cv_ending_on_a_frame_becomes_a_pdf() -> None:
    """CV Studio pins its closing terms to the foot of the page with a frame;
    LibreOffice cannot open a document that ends on one."""
    data = (
        Path(__file__).resolve().parents[1] / "cvstudio" / "examples" / "formatted-example.docx"
    ).read_bytes()
    [follow_up] = render_pdf.run(payload(), deps_for(data))
    result = follow_up.payload
    assert isinstance(result, DocumentPdfRenderedJob)
    assert result.error is None
    assert result.pdfBase64 is not None
    assert base64.b64decode(result.pdfBase64).startswith(b"%PDF-")


def test_without_libreoffice_the_reason_goes_back(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(office, "available", lambda: False)
    [follow_up] = render_pdf.run(payload(), deps_for(a_docx()))
    result = follow_up.payload
    assert isinstance(result, DocumentPdfRenderedJob)
    assert result.pdfBase64 is None
    assert result.error is not None
    assert "LibreOffice" in result.error


def test_any_file_gets_an_answer_not_a_crash() -> None:
    [follow_up] = render_pdf.run(payload(), deps_for(b"not a word file"))
    result = follow_up.payload
    assert isinstance(result, DocumentPdfRenderedJob)
    assert (result.pdfBase64 is None) != (result.error is None), "a PDF, or why not"


def test_a_word_job_description_becomes_a_pdf() -> None:
    """jd.render_pdf: the job's page previews a Word JD as it looks."""
    job = JdRenderPdfJob.model_validate(
        {
            "jdFileId": "jdf_01jbz6w0m0k8q9x2r3s4t5v6w7",
            "downloadUrl": "http://api.test/internal/files/x?sig=1",
        }
    )
    [follow_up] = render_jd_pdf.run(job, deps_for(a_docx()))
    assert follow_up.queue == "core"
    assert follow_up.kind == JobKind.jd_pdf_rendered
    result = follow_up.payload
    assert isinstance(result, JdPdfRenderedJob)
    assert result.error is None
    assert result.pdfBase64 is not None
    assert base64.b64decode(result.pdfBase64).startswith(b"%PDF-")


def attachment_job() -> OutlookAttachmentRenderPdfJob:
    return OutlookAttachmentRenderPdfJob.model_validate(
        {
            "previewId": "omp_01jbz6w0m0k8q9x2r3s4t5v6w7",
            "downloadUrl": "http://api.test/internal/files/x?sig=1",
        }
    )


@pytest.mark.parametrize(
    "make", [a_docx, lambda: b"{\\rtf1\\ansi Senior Accountant\\par}"], ids=["docx", "rtf"]
)
def test_a_word_attachment_becomes_a_pdf_to_preview_beside_the_email(make: Callable[[], bytes]) -> None:
    """email.attachment_render_pdf: a Word file attached to an email or draft is previewed as it looks."""
    [follow_up] = render_attachment_pdf.run(attachment_job(), deps_for(make()))
    assert follow_up.queue == "core"
    assert follow_up.kind == JobKind.email_attachment_pdf_rendered
    result = follow_up.payload
    assert isinstance(result, OutlookAttachmentPdfRenderedJob)
    assert result.previewId == "omp_01jbz6w0m0k8q9x2r3s4t5v6w7"
    assert result.error is None
    assert result.pdfBase64 is not None
    assert base64.b64decode(result.pdfBase64).startswith(b"%PDF-")


def test_any_attachment_gets_an_answer_not_a_crash() -> None:
    [follow_up] = render_attachment_pdf.run(attachment_job(), deps_for(b"PK\x03\x04 a broken file"))
    result = follow_up.payload
    assert isinstance(result, OutlookAttachmentPdfRenderedJob)
    assert (result.pdfBase64 is None) != (result.error is None), "a PDF, or why not"
