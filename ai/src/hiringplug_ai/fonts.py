"""The fonts formatted CVs are written in, and the look-alikes their PDFs use.

LibreOffice makes the PDFs. A font it does not have is drawn in another one
with other letter widths (DejaVu), so lines break in other places and the PDF
looks unlike the Word file. The AI worker's image carries a look-alike of each
font the CV templates use, with the same width letter for letter: Liberation,
Carlito and Caladea (packages), and Quattrocento Sans (deploy/fonts).

`python -m hiringplug_ai.fonts` checks them with a real PDF (the image's build
check in CI); it says which are missing and exits 1 if any is.
"""

from __future__ import annotations

import io
import re
import sys
import tempfile
from pathlib import Path

import docx

from . import office

# The font a Word file names, and the font its PDF is drawn in.
LOOK_ALIKES = {
    "Arial": "LiberationSans",
    "Times New Roman": "LiberationSerif",
    "Calibri": "Carlito",
    "Cambria": "Caladea",
    "Quattrocento Sans": "QuattrocentoSans",
}

# /BaseFont/ABCDEF+Carlito-Bold: the subset tag and the style dropped.
_BASE_FONT = re.compile(rb"/BaseFont\s*/(?:[A-Z]{6}\+)?([A-Za-z0-9]+)")


def pdf_fonts(pdf: bytes) -> set[str]:
    """The font families a PDF is drawn in."""
    return {m.decode("ascii") for m in _BASE_FONT.findall(pdf)}


def sample() -> bytes:
    """A Word file with a line in each font."""
    d = docx.Document()
    for font in LOOK_ALIKES:
        run = d.add_paragraph().add_run(f"{font}: Senior Auditor, statutory audit of listed groups")
        run.font.name = font
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def missing() -> list[str]:
    """The fonts whose look-alike the PDF of a Word file was not drawn in."""
    with tempfile.TemporaryDirectory(prefix="hp-fonts-") as tmp:
        path = Path(tmp) / "fonts.docx"
        path.write_bytes(sample())
        pdf = office.convert(path, Path(tmp), "pdf")
    if pdf is None:
        raise RuntimeError("LibreOffice could not make a PDF")
    drawn = pdf_fonts(pdf)
    return [font for font, alike in LOOK_ALIKES.items() if alike not in drawn]


def main() -> int:
    gone = missing()
    for font, alike in LOOK_ALIKES.items():
        print(f"{font}: {'MISSING' if font in gone else 'drawn in ' + alike}")
    return 1 if gone else 0


if __name__ == "__main__":
    sys.exit(main())
