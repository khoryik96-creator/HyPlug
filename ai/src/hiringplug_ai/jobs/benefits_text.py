"""The text of a client's benefits, ready for the AI (read_benefits.py): from
a paste or a file, in parts when it is long, with what the recruiter should
know of how it was read (pages that could not be, a scan whose figures may be
misread). The text itself is never logged. Pure but for the file reading:
unit tested.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..extraction import Limits, OcrEngine, extract
from ..extraction.aligned import as_cells
from ..extraction.text import clean_text
from .benefits_tables import astray

# How much of the text the AI is given at once: every fact answered in full fits its answer, and it
# leaves out less than from a whole handbook.
PART_CHARS = 14000
MAX_PARTS = 5  # with a paste as long as the API takes (ReadTextMax in Go) and its table's cells marked
MAX_CHARS = PART_CHARS * MAX_PARTS
_BLOCK = 1200  # a file longer still is weighed in pieces of about this size
WORDS_LEAST = 3  # a picture with fewer words than this has no text to read
FEW, MANY, MOSTLY = 2, 20, 0.7  # words a line, lines, and the share of them, of a picture of words apart

NO_TEXT = "There is no text in this file that Bola can read. Try a clearer picture, or paste the text."
FROM_PICTURE = (
    "This was read from a picture or a scan, where a figure can be misread and a benefit missed: compare "
    "what was read with it."
)
SCATTERED = (
    "The words of this picture stand apart from each other, so many can be missed or read out of place: go "
    "through the picture and add what is not here."
)
TOO_LONG = (
    "The file is longer than Bola reads at once: it read the parts that say most about benefits. Check the "
    "rest of the file, or paste a part of it to Bola on its own."
)
_LITTLE = re.compile(r"^Little text was read from the picture")  # the CV reader's advice, not this one's
_OCR = "tesseract"
_WORD = re.compile(r"[^\W\d_]{3,}")
_DIGIT = re.compile(r"\d")
_BENEFIT = re.compile(
    r"\b(?:leave|holiday|vacation|allowance|benefit|insurance|medical|dental|optical|outpatient|hospital\w*|"
    r"bonus|commission|reimburs\w*|claim|subsid\w*|entitle\w*|eligible|maternity|paternity|overtime|shift|"
    r"working hours|grade|epf|socso|cpf|pension|retirement|loan|per diem|travel|coverage|premium|"
    r"cuti|elaun|kemudahan|faedah|perubatan|gred|insurans|pinjaman|kelayakan|kadar|tuntutan)\b",
    re.IGNORECASE,
)
_RUPEE = re.compile(r"`(?=\s?\d)")  # the rupee sign of a font from before it had one of its own
# The ticks and crosses of Word's Wingdings fonts, which a file gives as characters of no meaning
_TICKED = dict.fromkeys((0xF0FC, 0xF0FE, 0xF050, 0xF052), "\u2713")
_SIGNS = _TICKED | dict.fromkeys((0xF0FB, 0xF0FD, 0xF04F, 0xF051), "\u2717")
_TABLE = " | "
_FIGURE = re.compile(r"\d")


@dataclass(frozen=True)
class Source:
    """The text to read, or why there is none (for the recruiter), and what they should know of it."""

    text: str | None = None
    error: str | None = None
    notes: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class Plain:
    """A paste's or a file's text as it is, or why there is none; pictured: read from a picture or a scan;
    scanned: a PDF's pages that were; refused: the file is not to be read at all (too long, damaged)."""

    text: str = ""
    error: str | None = None
    pictured: bool = False
    warnings: list[str] = field(default_factory=list)
    scanned: tuple[int, ...] = ()
    refused: bool = False


def plain_of(content_type: str, data: bytes, ocr: OcrEngine | None, limits: Limits) -> Plain:
    if content_type == "text/plain":
        text = clean_text(
            as_cells(data.decode("utf-8", errors="replace").translate(_SIGNS))
        )  # a pasted table kept a table
        return Plain(text) if text.strip() else Plain(error=NO_TEXT)
    result = extract(data, ocr=ocr, limits=limits, grid=True)  # a table: a row a line, its cells apart
    if result.status != "extracted":
        return Plain(error=result.error or NO_TEXT, scanned=result.scanned, refused=result.refused)
    text = _RUPEE.sub("\u20b9", (result.text or "").translate(_SIGNS))
    pictured = _OCR in result.extractor
    if not text.strip() or (pictured and len(_WORD.findall(text)) < WORDS_LEAST):
        return Plain(error=NO_TEXT, scanned=result.scanned)
    warnings = [w for w in result.warnings if not _LITTLE.match(w)]
    return Plain(text, pictured=pictured, warnings=warnings, scanned=result.scanned)


def source_of(content_type: str, data: bytes, ocr: OcrEngine | None, limits: Limits) -> Source:
    plain = plain_of(content_type, data, ocr, limits)
    if plain.error is not None:
        return Source(error=plain.error)
    apart = content_type.startswith("image/") and _scattered(plain.text)
    notes = [SCATTERED if apart else FROM_PICTURE] if plain.pictured else []
    return Source(plain.text, notes=[*notes, *astray(plain.text), *plain.warnings])


def _scattered(text: str) -> bool:
    """Whether most lines of a picture's text are a word or two: an infographic, not a page or a table."""
    lines = [line for line in text.splitlines() if line.strip()]
    short = sum(1 for line in lines if 1 <= len(_WORD.findall(line)) <= FEW and not _DIGIT.search(line))
    return len(lines) >= MANY and short >= len(lines) * MOSTLY


def _lines(text: str) -> list[str]:
    """The text's lines, one longer than a piece cut at its sentences or words."""
    out: list[str] = []
    for line in text.split("\n"):
        while len(line) > _BLOCK:
            cut = max(line.rfind(". ", 0, _BLOCK) + 1, 0) or line.rfind(" ", 0, _BLOCK)
            cut = cut if cut > _BLOCK // 2 else _BLOCK
            out.append(line[:cut])
            line = line[cut:].lstrip()  # noqa: PLW2901 - what is left of it
        out.append(line)
    return out


def _joints(lines: list[str]) -> list[int]:
    """How good a place each line is to start a part at: after an empty line best, inside a table worst."""
    return [
        0 if i and _TABLE in line and _TABLE in lines[i - 1] else 2 if i and not lines[i - 1].strip() else 1
        for i, line in enumerate(lines)
    ]


def _heading(lines: list[str], at: int) -> list[str]:
    """The heading row of the table a piece starts inside: without it, its cells say nothing of what."""
    top = at
    while top > 0 and _TABLE in lines[top] and _TABLE in lines[top - 1]:
        top -= 1
    return [lines[top]] if top < at else []


def split_text(text: str, size: int) -> list[str]:
    """The text in pieces of at most about size characters, cut where it reads on least."""
    lines = _lines(text)
    joints = _joints(lines)
    out: list[str] = []
    start = 0
    while start < len(lines):
        end, length = start, 0
        while end < len(lines) and length + len(lines[end]) + 1 <= size:
            length += len(lines[end]) + 1
            end += 1
        end = max(end, start + 1)
        if end < len(lines):
            back = range(end, start + max((end - start) // 2, 1) - 1, -1)  # never less than half a piece
            end = max(back, key=lambda i: (joints[i], i), default=end)
        out.append("\n".join([*_heading(lines, start), *lines[start:end]]).strip("\n"))
        start = end
    return [piece for piece in out if piece.strip()]


def _telling(piece: str) -> float:
    """How much a piece of a long file says of benefits."""
    return len(_BENEFIT.findall(piece)) + min(len(_FIGURE.findall(piece)) / 20, 3)


def in_parts(text: str) -> tuple[list[str], list[str]]:
    """The text as the AI is given it, a part a call, and what to tell the recruiter when some of a very
    long file was left out: the pieces that say least about benefits."""
    notes: list[str] = []
    if len(text) > MAX_CHARS:
        pieces = split_text(text, _BLOCK)
        room = MAX_CHARS - PART_CHARS // 2  # cut at good places, so parts are not always full
        kept: set[int] = set()
        for i in sorted(range(len(pieces)), key=lambda i: (-_telling(pieces[i]), i)):
            if len(pieces[i]) + 1 <= room and _telling(pieces[i]) > 0:
                kept.add(i)
                room -= len(pieces[i]) + 1
        text = "\n".join(pieces[i] for i in sorted(kept))
        notes.append(TOO_LONG)
    if len(text) <= PART_CHARS + PART_CHARS // 4:
        return [text], notes
    count = -(-len(text) // PART_CHARS)
    return split_text(text, max(-(-len(text) // count) + _BLOCK, PART_CHARS)), notes
