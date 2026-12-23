"""PDFs read at the same moment by several jobs. A crash of PDFium takes the
process with it, so each case runs in one of its own."""

import subprocess
import sys
from pathlib import Path

import pytest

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
