"""The fonts Word CVs are written in, and the look-alikes their PDFs use.

LibreOffice makes the PDFs. A font it does not have is drawn in another one
with other letter widths: lines break in other places, and text in a CV's
fixed-size text box runs past its end and is cut off (a Garamond CV drawn in
the much wider DejaVu lost a whole job in its preview). So the AI worker's
image carries a look-alike for each font CVs and CV templates commonly use:
a free copy with the same letter widths where one exists (Liberation for
Arial, Carlito for Calibri), else the free font closest in width. They come
from Debian packages, from pinned downloads (Google Fonts, Microsoft's
Selawik), from Wine (Tahoma, Wingdings) and from deploy/fonts; fontconfig
rules there map each Word name to its look-alike, and any other font to
Liberation (Sans, Serif or Mono). deploy/fonts/README.md says what is where
and why.

`python -m hiringplug_ai.fonts` checks them with a real PDF (the image's build
check in CI): each line of a Word file, in one font, must be drawn in that
font's look-alike, and Word's bullets and icons (Symbol, Wingdings, Font
Awesome) must be drawn, not left blank. It says what each line was drawn in
and exits 1 if any is wrong.
"""

from __future__ import annotations

import io
import re
import sys
import tempfile
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

import docx
import pdfplumber
import pypdfium2
from docx.oxml.ns import qn
from docx.shared import Pt
from PIL import Image

from . import office
from .font_list import ICONS, LOOK_ALIKES

__all__ = ["ICONS", "LOOK_ALIKES", "Line", "checks", "drawn", "missing", "pdf_fonts", "report", "sample"]

TEXT = "Senior Auditor, statutory audit of listed groups"
# A font no computer has: drawn in the fallback, never in DejaVu (too wide).
UNKNOWN = "HyPlug Unknown Font"
TOO_WIDE = "DejaVu"
_SCALE = 2  # pixels a point when looking for a character's ink

# /BaseFont/ABCDEF+Carlito-Bold: the subset tag and the style dropped.
_BASE_FONT = re.compile(rb"/BaseFont\s*/(?:[A-Z]{6}\+)?([A-Za-z0-9]+)")
_FAMILY = re.compile(r"(?:[A-Z]{6}\+)?([A-Za-z0-9]+)")


def pdf_fonts(pdf: bytes) -> set[str]:
    """The font families a PDF is drawn in."""
    return {m.decode("ascii") for m in _BASE_FONT.findall(pdf)}


def checks() -> list[tuple[str, str, str]]:
    """What sample() writes, line by line: font, text, the look-alike it must be drawn in."""
    return [(font, TEXT, alike) for font, alike in LOOK_ALIKES.items()] + [
        (font, char * 3, alike) for font, char, alike in ICONS
    ]


def sample() -> bytes:
    """A Word file with a line in each font, numbered: '000 ' in Arial, then the text in the font."""
    d = docx.Document()
    for number, (font, text, _) in enumerate([*checks(), (UNKNOWN, TEXT, "")]):
        paragraph = d.add_paragraph()
        _run(paragraph, f"{number:03d} ", "Arial")
        _run(paragraph, text, font)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _run(paragraph: object, text: str, font: str) -> None:
    run = paragraph.add_run(text)  # type: ignore[attr-defined]
    run.font.name = font
    run.font.size = Pt(11)
    fonts = run._element.rPr.rFonts  # python-docx has no setting for these
    for script in ("w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(script), font)


@dataclass
class Line:
    fonts: set[str]  # the families its text was drawn in
    inked: bool  # every character left a mark (none blank)


def drawn(pdf: bytes) -> dict[int, Line]:
    """Each numbered line of sample()'s PDF: what its text after the number was drawn in."""
    lines: dict[int, Line] = {}
    with pdfplumber.open(io.BytesIO(pdf)) as doc:
        pages = pypdfium2.PdfDocument(pdf)
        for index, page in enumerate(doc.pages):
            image = pages[index].render(scale=_SCALE).to_pil().convert("L")
            rows: dict[float, list[dict[str, object]]] = defaultdict(list)
            for char in page.chars:
                rows[round(float(char["matrix"][5]), 1)].append(char)  # its baseline
            for chars in rows.values():
                chars.sort(key=lambda c: float(c["x0"]))  # type: ignore[arg-type]
                label = "".join(str(c["text"]) for c in chars[:3])
                if not label.isdigit():
                    continue
                text = [c for c in chars[3:] if c["text"] != " "]
                lines[int(label)] = Line(
                    {_family(str(c["fontname"])) for c in text},
                    bool(text) and all(_has_ink(image, c) for c in text),
                )
    return lines


def _family(fontname: str) -> str:
    m = _FAMILY.match(fontname)
    return m.group(1) if m else fontname


def _has_ink(image: Image.Image, char: dict[str, object]) -> bool:
    x0, top, x1, bottom = (round(float(char[k]) * _SCALE) for k in ("x0", "top", "x1", "bottom"))  # type: ignore[arg-type]
    darkest = image.crop((x0, top, x1, bottom)).getextrema()[0]  # a grey image: (darkest, lightest)
    return isinstance(darkest, int | float) and darkest < 128


def pdf_of_sample() -> bytes:
    with tempfile.TemporaryDirectory(prefix="hp-fonts-") as tmp:
        path = Path(tmp) / "fonts.docx"
        path.write_bytes(sample())
        pdf = office.convert(path, Path(tmp), "pdf")
    if pdf is None:
        raise RuntimeError("LibreOffice could not make a PDF")
    return pdf


def report(pdf: bytes) -> list[tuple[str, str, bool]]:
    """Each line: the font, what it was drawn in, and whether that is right."""
    lines = drawn(pdf)
    out = []
    for number, (font, _, alike) in enumerate(checks()):
        line = lines.get(number, Line(set(), inked=False))
        out.append((font, ", ".join(sorted(line.fonts)) or "nothing", line.fonts == {alike} and line.inked))
    line = lines.get(len(checks()), Line(set(), inked=False))
    fine = bool(line.fonts) and not any(name.startswith(TOO_WIDE) for name in line.fonts)
    out.append((f"{UNKNOWN} (any other font)", ", ".join(sorted(line.fonts)) or "nothing", fine))
    return out


def missing() -> list[str]:
    """The fonts whose line of a Word file's PDF was not drawn in their look-alike."""
    return [font for font, _, fine in report(pdf_of_sample()) if not fine]


def main() -> int:
    rows = report(pdf_of_sample())
    for font, seen, fine in rows:
        print(f"{font}: {'drawn in ' if fine else 'WRONG, drawn in '}{seen}")
    wrong = sum(1 for *_, fine in rows if not fine)
    print(f"{len(rows) - wrong} of {len(rows)} right")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
