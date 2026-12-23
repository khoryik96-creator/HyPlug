"""A CV's particulars that say where someone comes from (Nationality,
Citizenship, Place of birth), however they are laid out: beside their label
("Nationality: Saudi", a table's "Nationality | Saudi", columns), on the line
under it, or in the row under a row of labels. Their value is never where
someone lives, and a relative's ("Spouse Nationality") is not the
candidate's."""

from __future__ import annotations

import re
from dataclasses import dataclass, replace

from .countries import nationality_named
from .layout import Line

NATIONALITY = r"(?:nationality|citizenship|(?:ke)?warganegara(?:an)?)"
_BIRTH = r"(?:(?:place|country|city|town)\s+of\s+(?:birth|origin)|birth\s*place|tempat\s+lahir|negara\s+asal)"

# A relative, and whose: "Spouse", "Father's", "Next of Kin's".
_RELATIVE = (
    r"\b(?:spouse|wife|husband|father|mother|parents?|child(?:ren)?|sons?|daughters?|next\s+of\s+kin|"
    r"isteri|suami|bapa|ibu)(?:['\u2019]s?|s)?"
)
_RELATIVES = re.compile(_RELATIVE + r"(?:\s+(?:current|present))?\s*[-\u2013]?\s*$", re.I)
_BESIDE_RELATIVE = re.compile(_RELATIVE + r"[^|\t()]*\([^()]*$", re.I)  # "Spouse: Mei Tan (Nationality: ...)"
_FAMILY = re.compile(
    rf"^\W*(?:{_RELATIVE}|family|keluarga)\s+(?:details|particulars|information|background|members?)\W*$",
    re.I,
)
_FAMILY_AT_MOST = 12  # lines, as a references section's


def of_a_relative(text: str, at: int) -> bool:
    """Whether the label at a place in a line is a relative's ("Spouse
    Nationality", "Father's Nationality", "Spouse: Mei Tan (Nationality: ...")."""
    before = text[:at]
    return bool(_RELATIVES.search(before) or _BESIDE_RELATIVE.search(before))


def family_lines(lines: list[Line]) -> set[int]:
    """The lines under a heading about relatives ("Spouse Details"), to the
    next heading or a dozen lines."""
    out: set[int] = set()
    left = 0
    for n, line in enumerate(lines):
        if _FAMILY.match(line.text):
            left = _FAMILY_AT_MOST
        elif line.heading:
            left = 0
        elif left:
            out.add(n)
            left -= 1
    return out


# A label with nothing else: a line of its own, or a cell of a table's first row.
_LABEL = (
    rf"(?P<nationality>{NATIONALITY})|(?P<birth>(?:date\s*(?:and|&|/)\s*)?{_BIRTH})|(?:full\s+|first\s+|last\s+)?name|"
    r"e-?mail(?:\s+address)?|(?:tele)?phone|mobile|contact|address|city|town|state|country(?:\s+of\s+residence)?|"
    r"(?:post(?:al)?\s*|zip\s*)code|date\s+of\s+birth|birth\s*date|d\.?o\.?b\.?|age|gender|sex|race|religion|"
    r"marital\s+status|status|passport|nric|i\.?/?c\.?|languages?|visa(?:\s+status)?|height|weight|"
    r"umur|jantina|bangsa|agama|alamat|nama"
)
_ONLY_LABEL = re.compile(rf"^\W*(?:{_LABEL})(?:\s+(?:no\.?|number))?\s*(?:\([^)]*\))?\s*[:：|]?\s*$", re.I)
_CELL = re.compile(r"(?:(?!\s{3})[^|\t])+")

# The same labels with their value on the line: after ":", "|", a dash, a tab or spaces.
_NEXT_LABEL = r"\s+[^\W\d_][\w.]*(?:\s[^\W\d_]\w*)?\s*[:：]"
_BESIDE = re.compile(
    rf"\b(?:(?P<nationality>{NATIONALITY})|{_BIRTH})\b(?:\s*\([^)]*\))?(?P<gap>(?:\s*[:：|\u2013\u2014-])+\s*|\s+)"
    rf"(?P<value>(?(nationality)[^|•·,;\t]|[^|•·;\t])*?)(?=[|•·;\t]|(?(nationality),|(?!))|\s{{3}}|$|{_NEXT_LABEL})",
    re.I,
)


@dataclass(frozen=True)
class Under:
    """A value on another line than its label."""

    label: int  # the label's line
    line: int
    start: int
    end: int
    nationality: bool  # else where someone was born
    joined: bool  # right below its label, alone on its line: one quote


def _cells(text: str) -> list[re.Match[str]]:
    return [m for m in _CELL.finditer(text) if m.group().strip()]


def values_under(lines: list[Line]) -> list[Under]:
    """The nationalities and places of birth written under their labels: on
    the next line, or in the next row of a table, in the label's column."""
    out: list[Under] = []
    n = 0
    while n < len(lines):
        run = _labels_from(lines, n)
        if run:
            out += _under_a_run(lines, n, run)
        elif n + 1 < len(lines):
            out += _under_a_row(lines, n)
        n += max(len(run), 1)
    return out


def _labels_from(lines: list[Line], n: int) -> list[re.Match[str]]:
    """The labels alone on their lines, one after another, from line n."""
    run: list[re.Match[str]] = []
    for line in lines[n:]:
        if line.heading or not (m := _ONLY_LABEL.match(line.text)):
            break
        run.append(m)
    return run


def _under_a_run(lines: list[Line], n: int, run: list[re.Match[str]]) -> list[Under]:
    """Below labels one after another, their values come in the same order
    ("Nationality", "Gender", "Saudi", "Male"); the last label's may be right
    below it, when those before it are left empty."""
    out: list[Under] = []
    below = n + len(run)
    for k, m in enumerate(run):
        country = bool(m.group("nationality"))
        if not country and not m.group("birth"):
            continue
        for at in dict.fromkeys([below + k, *([below] if k == len(run) - 1 else [])]):
            if at >= len(lines) or lines[at].heading:
                continue
            text = lines[at].text
            if nationality_named(text) if country else not re.search(r"[:：@]", text):
                out.append(Under(n + k, at, 0, len(text), country, at == n + k + 1))
                break
    return out


def _under_a_row(lines: list[Line], n: int) -> list[Under]:
    """In the row under a row of labels ("Nationality | Date of birth | Gender")."""
    cells = _cells(lines[n].text)
    labels = [m for c in cells if (m := _ONLY_LABEL.match(c.group()))]
    values = _cells(lines[n + 1].text)
    if len(cells) < 2 or not len(cells) == len(labels) == len(values):
        return []
    return [
        Under(n, n + 1, c.start(), c.end(), bool(m.group("nationality")), False)
        for m, c in zip(labels, values, strict=True)
        if m.group("nationality") or m.group("birth")
    ]


_LEFT_OVER = re.compile(r"\s{3,}[|•·](?=\s)")  # a separator after a blank: "          | Ipoh, Perak"


def with_blanks(line: Line, text: str) -> Line:
    """A line with parts of its text blanked, and the separators after them."""
    if text == line.text:
        return line
    return replace(line, text=_LEFT_OVER.sub(lambda m: " " * len(m.group()), text))


def without_origins(lines: list[Line]) -> list[Line]:
    """The lines with every nationality and place of birth blanked out, other
    text where it was: what may say where someone lives."""

    def blank(m: re.Match[str]) -> str:
        # After one space only when the label starts its line: not "good citizenship Kenya trip".
        a_field = re.search(r"\S|\s{2}", m.group("gap")) or not re.search(r"\w", m.string[: m.start()])
        return " " * len(m.group()) if a_field else m.group()

    texts = [_BESIDE.sub(blank, x.text) for x in lines]
    for u in values_under(lines):
        text = texts[u.line]
        texts[u.line] = text[: u.start] + " " * (u.end - u.start) + text[u.end :]
    return [with_blanks(x, text) for x, text in zip(lines, texts, strict=True)]


def up_to_a_blank(said: str, line: Line, blanked: Line) -> str:
    """What a blanked line says up to where it was blanked: the CV's own text, to quote."""
    if line.text == blanked.text or (at := blanked.text.find(said)) < 0:
        return said
    kept = next((k for k, c in enumerate(said) if line.text[at + k] != c), len(said))
    return said[:kept].rstrip(" ,")
