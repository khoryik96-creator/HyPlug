"""PDFs read at the same moment by several jobs, one of them stuck, or its
reader crashed: the worker and its other jobs go on. A crash of PDFium takes
the process with it, so the first cases run in one of their own."""

import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

import pytest

from hiringplug_ai import pdf_check, pdfium
from hiringplug_ai.extraction import ocr
from hiringplug_ai.extraction.limits import Limits

from .documents import join_pdfs, text_pdf, veiled_pdf

START = """
import io, sys, threading, time
sys.path[:0] = [{here!r}]
from hiringplug_ai import pdf_check
from hiringplug_ai.extraction import ocr
from hiringplug_ai.extraction.limits import Limits
from docx import Document
from tests.documents import text_pdf

LINES = ["Closed the books of two companies each month, number %d" % n for n in range(60)]
word = Document()
for line in LINES:
    word.add_paragraph(line)
kept = io.BytesIO()
word.save(kept)
docx, pdf = kept.getvalue(), text_pdf(LINES[:35], LINES[35:], LINES[:1])

reader = ocr.TesseractOcr()
reader._read_upright = lambda *_, **__: "read"  # Tesseract is a process of its own: only the drawing counts

def compared():
    found = pdf_check.compare(docx, pdf)
    assert found is not None and not found.any(), found

def scanned():
    assert len(reader.read_pdf_pages(pdf, [1, 2, 3], Limits(ocr_dpi=60)).texts) == 3

failed = []
def job(work):
    end = time.monotonic() + 4
    try:
        while time.monotonic() < end:
            work()
    except BaseException as error:
        failed.append(error)
        raise

jobs = [threading.Thread(target=job, args=(work,)) for work in ({jobs})]
[one.start() for one in jobs]
[one.join() for one in jobs]
sys.exit(1 if failed else 0)
"""


@pytest.mark.parametrize(
    "jobs", ["compared, compared, compared", "scanned, scanned, scanned", "compared, scanned, scanned"]
)
def test_pdfs_read_at_the_same_moment_do_not_end_the_worker(jobs: str) -> None:
    script = START.format(here=str(Path(__file__).parents[1]), jobs=jobs)
    ran = subprocess.run(  # noqa: S603
        [sys.executable, "-c", script], check=False, capture_output=True, text=True, timeout=60
    )
    assert ran.returncode == 0, f"ended with {ran.returncode}: {ran.stderr[-1500:]}"


class Drawn(ocr.TesseractOcr):
    """Tesseract is a program of its own: only the drawing counts here."""

    def _read_upright(self, image: Any, limits: Limits, deadline: float, *, grid: bool = False) -> str:
        return "read"


PAGE = text_pdf(["Closed the books of two companies each month"])
STUCK = veiled_pdf(60)  # minutes


def test_a_page_that_is_too_slow_is_left_out_and_the_others_are_read() -> None:
    began = time.monotonic()
    pages = Drawn().read_pdf_pages(
        join_pdfs(PAGE, STUCK, PAGE), [1, 2, 3], Limits(page_draw_timeout_seconds=3)
    )
    assert (pages.texts, pages.skipped, pages.slow) == ({1: "read", 3: "read"}, [2], True)
    assert time.monotonic() - began < 30


def test_nobody_waits_for_a_page_that_is_stuck() -> None:
    ended = {}

    def job(name: str, pdf: bytes) -> None:
        Drawn().read_pdf_pages(pdf, [1], Limits(page_draw_timeout_seconds=8))
        ended[name] = time.monotonic()

    stuck = threading.Thread(target=job, args=("stuck", STUCK))
    stuck.start()
    time.sleep(1)  # it is being drawn
    job("other", PAGE)
    assert pdf_check.compare(b"no Word file", PAGE) is None
    assert stuck.is_alive()
    stuck.join()
    assert ended["other"] < ended["stuck"]


@pytest.fixture
def crashes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Every program started crashes, as PDFium does on some files."""
    python = tmp_path / "python"
    python.write_text("#!/bin/sh\ncat > /dev/null\nkill -SEGV $$\n")
    python.chmod(0o755)
    monkeypatch.setattr(sys, "executable", str(python))


@pytest.mark.usefixtures("crashes")
def test_a_crash_costs_the_page_not_the_worker(caplog: pytest.LogCaptureFixture) -> None:
    pages = Drawn().read_pdf_pages(PAGE, [1], Limits())
    assert (pages.texts, pages.skipped, pages.slow) == ({}, [1], False)
    assert pdf_check.compare(PAGE, PAGE) is None  # so the preview is shown as it is
    assert [record.__dict__["reason"] for record in caplog.records] == [
        "pdfium ended with -11: ",
        "pdf_check ended with -11: ",
    ]


def test_a_page_too_large_to_draw_is_left_out() -> None:
    pages = Drawn().read_pdf_pages(join_pdfs(PAGE, PAGE), [2], Limits(max_image_pixels=1000))
    assert (pages.texts, pages.skipped, pages.slow) == ({}, [2], False)


def test_a_comparison_that_takes_too_long_is_given_up(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pdf_check, "SECONDS", 0.001)
    assert pdf_check.compare(PAGE, PAGE) is None


def test_what_goes_wrong_is_told_without_the_documents_words() -> None:
    with pytest.raises(pdfium.StoppedError, match=r"^pdfium ended with 1: PdfiumError$"):
        pdfium.draw(b"Dana Lim, +60 12-345 6789", 1, scale=1, most_pixels=9, seconds=30)


def test_the_worker_itself_never_uses_pdfium() -> None:
    """fonts.py is a tool of its own, run when the image is built; the others are started by apart()."""
    source = Path(pdfium.__file__).parent
    using = {file.name for file in source.rglob("*.py") if "pypdfium2" in file.read_text()}
    assert using == {"fonts.py", "pdf_check.py", "pdfium.py"}
    assert not [
        file.name for file in source.rglob("*.py") if ".to_image(" in file.read_text()
    ]  # pdfplumber's
