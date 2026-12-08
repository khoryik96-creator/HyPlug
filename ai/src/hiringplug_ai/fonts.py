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
font's look-alike, its bold line in the look-alike's own bold (not the
regular thickened, which is narrower than a real bold), never as outlines
(LibreOffice draws a variable font so, under a wrong name), and Word's
bullets and icons (Symbol, Wingdings, Font Awesome) must be drawn, not left
blank. It says what each line was drawn in and exits 1 if any is wrong.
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
from pdfminer.pdftypes import resolve1
from pdfminer.psparser import literal_name
from PIL import Image

from . import office
from .font_list import ICONS, LOOK_ALIKES, NO_BOLD

__all__ = [
    "ICONS",
    "LOOK_ALIKES",
    "NO_BOLD",
    "Check",
    "Line",
    "checks",
    "drawn",
    "pdf_of",
    "report",
    "sample",
]

TEXT = "Senior Auditor, statutory audit of listed groups"
# A font no computer has: drawn in the fallback, never in DejaVu (too wide).
UNKNOWN = "HyPlug Unknown Font"
TOO_WIDE = "DejaVu"
_SCALE = 2  # pixels a point when looking for a character's ink

# ABCDEF+Carlito-Bold: the subset tag and the style dropped.
_FAMILY = re.compile(r"(?:[A-Z]{6}\+)?([A-Za-z0-9]+)")
_SUBSET = re.compile(r"^[A-Z]{6}\+")


@dataclass(frozen=True)
class Check:
    font: str  # as the Word file names it
    text: str
    alike: str  # the look-alike's family, as the PDF names it
    bold: bool = False


def checks() -> list[Check]:
    """What sample() writes, line by line: each font, each icon, then each font in bold."""
    return (
        [Check(font, TEXT, alike) for font, alike in LOOK_ALIKES.items()]
        + [Check(font, char * 3, alike) for font, char, alike in ICONS]
        + [Check(font, TEXT, alike, bold=True) for font, alike in LOOK_ALIKES.items() if font not in NO_BOLD]
    )


def sample(lines: list[Check] | None = None) -> bytes:
    """A Word file with a line for each check, numbered: '000 ' in Arial, then the text in its font.

    The last line is in a font no computer has.
    """
    d = docx.Document()
    for number, check in enumerate([*(checks() if lines is None else lines), Check(UNKNOWN, TEXT, "")]):
        paragraph = d.add_paragraph()
        _run(paragraph, f"{number:03d} ", "Arial", bold=False)
        _run(paragraph, check.text, check.font, bold=check.bold)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _run(paragraph: object, text: str, font: str, *, bold: bool) -> None:
    run = paragraph.add_run(text)  # type: ignore[attr-defined]
    run.font.name = font
    run.font.size = Pt(11)
    run.font.bold = bold
    fonts = run._element.rPr.rFonts  # python-docx has no setting for these
    for script in ("w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(script), font)


@dataclass
class Line:
    names: set[str]  # the fonts its text was drawn in, as the PDF names them (Carlito-Bold)
    inked: bool  # every character left a mark (none blank)
    outlines: bool = False  # some was drawn as outlines (a Type 3 font), not as a font

    @property
    def fonts(self) -> set[str]:
        """Their families (Carlito)."""
        return {_family(name) for name in self.names}


def drawn(pdf: bytes) -> dict[int, Line]:
    """Each numbered line of sample()'s PDF: what its text after the number was drawn in."""
    lines: dict[int, Line] = {}
    with pdfplumber.open(io.BytesIO(pdf)) as doc:
        pages = pypdfium2.PdfDocument(pdf)
        for index, page in enumerate(doc.pages):
            image = pages[index].render(scale=_SCALE).to_pil().convert("L")
            outlined = _type3_fonts(page)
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
                    {_SUBSET.sub("", str(c["fontname"])) for c in text},
                    bool(text) and all(_has_ink(image, c) for c in text),
                    any(c["fontname"] in outlined for c in text),
                )
    return lines


def _type3_fonts(page: pdfplumber.page.Page) -> set[str]:
    """The page's Type 3 fonts, by the name its characters carry."""
    names = set()
    for ref in (resolve1(page.page_obj.resources.get("Font")) or {}).values():
        spec = resolve1(ref)
        if literal_name(spec.get("Subtype")) == "Type3":
            descriptor = resolve1(spec.get("FontDescriptor")) or {}
            names.add(literal_name(resolve1(descriptor.get("FontName", "unknown"))))  # as pdfminer names it
    return names


def _family(fontname: str) -> str:
    m = _FAMILY.match(fontname)
    family = m.group(1) if m else fontname
    return family.removesuffix("Bold") or family  # Wine's Tahoma Bold is WineTahomaBold


def _has_ink(image: Image.Image, char: dict[str, object]) -> bool:
    x0, top, x1, bottom = (round(float(char[k]) * _SCALE) for k in ("x0", "top", "x1", "bottom"))  # type: ignore[arg-type]
    darkest = image.crop((x0, top, x1, bottom)).getextrema()[0]  # a grey image: (darkest, lightest)
    return isinstance(darkest, int | float) and darkest < 128


def pdf_of(word: bytes) -> bytes:
    with tempfile.TemporaryDirectory(prefix="hp-fonts-") as tmp:
        path = Path(tmp) / "fonts.docx"
        path.write_bytes(word)
        pdf = office.convert(path, Path(tmp), "pdf")
    if pdf is None:
        raise RuntimeError("LibreOffice could not make a PDF")
    return pdf


def report(pdf: bytes, lines: list[Check] | None = None) -> list[tuple[str, str, bool]]:
    """Each line of sample(lines)'s PDF: the font, what it was drawn in, and whether that is right."""
    wanted = checks() if lines is None else lines
    seen = drawn(pdf)
    nothing = Line(set(), inked=False)
    regular = {check.font: seen.get(n, nothing) for n, check in enumerate(wanted) if not check.bold}
    out = []
    for number, check in enumerate(wanted):
        line = seen.get(number, nothing)
        fine = line.fonts == {check.alike} and line.inked and not line.outlines
        if check.bold:
            # LibreOffice thickens the regular when it finds no bold: the same font, narrower than a bold.
            fine = fine and line.names != regular.get(check.font, nothing).names
        out.append((f"{check.font}{' bold' if check.bold else ''}", _says(line), fine))
    line = seen.get(len(wanted), nothing)
    fine = (
        bool(line.names) and not line.outlines and not any(name.startswith(TOO_WIDE) for name in line.names)
    )
    out.append((f"{UNKNOWN} (any other font)", _says(line), fine))
    return out


def _says(line: Line) -> str:
    return (", ".join(sorted(line.names)) or "nothing") + (" (as outlines)" if line.outlines else "")


def main() -> int:
    rows = report(pdf_of(sample()))
    for font, seen, fine in rows:
        print(f"{font}: {'drawn in ' if fine else 'WRONG, drawn in '}{seen}")
    wrong = sum(1 for *_, fine in rows if not fine)
    print(f"{len(rows) - wrong} of {len(rows)} right")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
