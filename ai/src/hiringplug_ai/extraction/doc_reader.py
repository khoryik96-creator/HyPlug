"""Old Word (.doc) files.

antiword first: small, fast, and enough for most files. Some .doc files it
cannot read ("is not a Word Document": other Word versions, files saved by
other programs); LibreOffice converts those to .docx, which the Word reader
then reads like any other, headers, tables and text boxes included. antiword
also leaves out a page's header and text boxes, where many CVs put the name,
email and phone: when its text has no email address, LibreOffice's is used
if it has one. What antiword does print of a page's header or text boxes
comes at the very end, after a line of dashes: that short block is put
first, where a CV's name is looked for, when it has a contact as a header
does (1.199.1: a CV's name in its header was read as its file name). Each
tool runs in its own temporary folder with a time limit; missing tools are
skipped. For a table of values (grid) LibreOffice comes first: antiword gives a
cell merged across rows or columns to its first one only.
"""

from __future__ import annotations

import logging
import re
import shutil
import subprocess
import tempfile
from dataclasses import replace
from pathlib import Path

from .. import office
from .docx_reader import extract_docx
from .limits import DocumentRejectedError, Limits
from .result import Extraction
from .text import clean_text

log = logging.getLogger(__name__)

ANTIWORD_TIMEOUT_SECONDS = 30
_PICTURE = re.compile(r"\[pic\]")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
# antiword's line before what it prints of the header and text boxes, at the end of the text.
_ASIDE = re.compile(r"^-{23}$", re.MULTILINE)
# At most this many lines after it are taken for a header (a name, an address, a phone, an email...).
_ASIDE_LINES = 12
# A header has a way to reach the person; a footnote or a footer does not.
_CONTACT = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+|\+?\d[\d ()-]{7,}\d")


def aside_first(text: str) -> str:
    """antiword's text with the short block after its last line of dashes (a
    page's header, text boxes) put first: a CV's name and contacts are often
    there. Text without one, with a longer one, or with one that has no email
    or phone (a footnote, a footer), is as it was. Pure: unit tested."""
    ends = list(_ASIDE.finditer(text))
    if not ends:
        return text
    cut = ends[-1]
    aside = text[cut.end() :].strip("\n")
    lines = [line for line in aside.splitlines() if line.strip()]
    if not lines or len(lines) > _ASIDE_LINES or not _CONTACT.search(aside):
        return text
    return aside + "\n\n" + text[: cut.start()].rstrip("\n") + "\n"


def extract_doc(data: bytes, limits: Limits, *, grid: bool = False) -> Extraction:
    with tempfile.TemporaryDirectory(prefix="hp-doc-") as tmp:
        path = Path(tmp) / "cv.doc"
        path.write_bytes(data)
        if grid:
            as_docx = office.convert(path, Path(tmp), "docx")
            result = extract_docx(as_docx, limits, grid=True) if as_docx is not None else None
            if result is not None and result.status == "extracted":
                return replace(result, extractor=f"libreoffice+{result.extractor}")
        text = _antiword(path)
        read = (
            Extraction("extracted", clean_text(_PICTURE.sub("", aside_first(text))), None, "antiword@0.37")
            if text and text.strip()
            else None
        )
        if read is not None and _EMAIL.search(read.text or ""):
            return read
        converted = office.convert(path, Path(tmp), "docx")
        if converted is not None:
            result = extract_docx(converted, limits)
            if read is None or (result.status == "extracted" and _EMAIL.search(result.text or "")):
                return replace(result, extractor=f"libreoffice+{result.extractor}")
        if read is not None:
            return read
    raise DocumentRejectedError(
        "This old Word (.doc) file could not be read. "
        "Open it in Word, save it as .docx or PDF, and upload that."
    )


def _antiword(path: Path) -> str | None:
    exe = shutil.which("antiword")
    if not exe:
        return None
    try:
        # -w 0: one line per paragraph, as the other readers produce.
        done = subprocess.run(  # noqa: S603 - fixed program, our own temporary file
            [exe, "-w", "0", str(path)], capture_output=True, timeout=ANTIWORD_TIMEOUT_SECONDS, check=False
        )
    except subprocess.TimeoutExpired:
        log.warning("antiword timed out")
        return None
    if done.returncode != 0:
        return None
    return done.stdout.decode("utf-8", errors="replace")
