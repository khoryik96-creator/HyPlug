"""Work-history tables in PDFs drawn without rules: columns kept apart only
by space, under a header naming them ("Company_Name  Client_Name  Project
From  To"). Read line by line, a row's cells run together ("IBM India Pvt
Ltd StateStreet Corporation State Street Corporation 23 Feb 2016 Till to
date"), so its employer cannot be told from its client, and the header is
read as an employer. Here such a table is read by its header's columns, a
row's wrapped lines kept with it, and written as tables.py writes a ruled
one: "Duration: ...", then "Organization: ...", "Client: ...".
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from itertools import pairwise
from statistics import median
from typing import Any

from .spacing import Row, word_options, word_rows
from .tables import WorkTable

_ROLE = re.compile(r"^(?:role|position|designation|job\s*title|title|jawatan)$", re.I)
_ORG = re.compile(
    r"^(?:organi[sz]ation(?:\s+name)?|company(?:\s+name)?|employer(?:\s+name)?|syarikat)$", re.I
)
_DATES = re.compile(r"^(?:duration|period|dates?|tenure)$", re.I)
_FROM = re.compile(r"^(?:from|start(?:\s+date)?|since)$", re.I)
_TO = re.compile(r"^(?:to|till|until|end(?:\s+date)?)$", re.I)
_OTHER = re.compile(
    r"^(?:clients?(?:\s+name)?|customers?|projects?(?:\s+name)?|location|place|industry|domain|s\.?\s*no\.?|sr\.?\s*no\.?)$",
    re.I,
)
_DATED = re.compile(r"\d|^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?$", re.I)

MIN_COLUMNS = 3
MAX_ROWS = 80  # lines of a table, at most


@dataclass(frozen=True)
class Column:
    name: str
    left: float  # where its header starts
    right: float  # and ends


def header_name(text: str) -> str:
    """A header cell as words: "Company_Name" is "Company Name"."""
    return " ".join(text.replace("_", " ").strip(" :").split())


def _kind(name: str) -> str | None:
    for kind, rule in (
        ("role", _ROLE),
        ("org", _ORG),
        ("dates", _DATES),
        ("from", _FROM),
        ("to", _TO),
        ("other", _OTHER),
    ):
        if rule.match(name):
            return kind
    return None


def is_work_header(names: list[str]) -> bool:
    """Every cell a column a work history has, an employer or a role among
    them, and its dates (one column, or From and To). Pure: unit tested."""
    kinds = [_kind(n) for n in names]
    if len(names) < MIN_COLUMNS or None in kinds:
        return False
    dated = "dates" in kinds or ("from" in kinds and "to" in kinds)
    return dated and ("org" in kinds or "role" in kinds)


def cells(words: list[dict[str, Any]]) -> list[tuple[float, float, str]]:
    """A line's words grouped into cells by the wide gaps between them (a
    gap of over two letters' width), each with where it starts and ends."""
    if not words:
        return []
    widths = [(float(w["x1"]) - float(w["x0"])) / max(1, len(str(w["text"]))) for w in words]
    gap = 2 * median(widths)
    out: list[tuple[float, float, list[str]]] = []
    for w in sorted(words, key=lambda w: float(w["x0"])):
        if not out or float(w["x0"]) - out[-1][1] > gap:
            out.append((float(w["x0"]), float(w["x1"]), []))
        out[-1] = (out[-1][0], float(w["x1"]), out[-1][2])
        out[-1][2].append(str(w["text"]))
    return [(x0, x1, " ".join(ws)) for x0, x1, ws in out]


def column_of(columns: list[Column], word: dict[str, Any]) -> int:
    """The column a word is in, by its middle: columns meet halfway across
    the gap between their headers, so a cell centred or set right under its
    header (starting left of it) is still its own. Pure: unit tested."""
    middle = (float(word["x0"]) + float(word["x1"])) / 2
    found = 0
    for i in range(1, len(columns)):
        if middle >= (columns[i - 1].right + columns[i].left) / 2:
            found = i
    return found


def span(columns: list[Column]) -> tuple[float, float]:
    """Where the table's words are, left to right: from a little left of its
    first header to its last column's likely width past its header (text
    beside it, a sidebar, is not the table's)."""
    lead = max(12.0, (columns[1].left - columns[0].right) if len(columns) > 1 else 12.0)
    pitch = max(c.left - p.left for p, c in pairwise(columns)) if len(columns) > 1 else 0.0
    return columns[0].left - lead, max(columns[-1].right, columns[-1].left + pitch) + lead


def is_heading(text: str, gap: float, height: float, dated: bool) -> bool:
    """Whether a line under a table is the next heading, ending it: "Skills:",
    or a short line in capitals set apart from the table ("EDUCATION"), never
    a row with a date nor a cell wrapped onto the next line ("LIMITED").
    Pure: unit tested."""
    if dated:
        return False
    if text.rstrip().endswith(":"):
        return True
    return text.isupper() and len(text.split()) <= 4 and gap > 0.8 * height


def table_rows(columns: list[Column], lines: list[list[dict[str, Any]]]) -> list[dict[str, list[str]]]:
    """The table's rows from the lines under its header: a line with a date
    where the dates are starts a row, the lines after it (its cells wrapped)
    are added to it. Pure: unit tested."""
    rows: list[dict[str, list[str]]] = []
    for words in lines:
        by_column = _by_column(columns, words)
        starts = _dated(columns, by_column)
        if starts or not rows:
            rows.append({})
        for i, ws in by_column.items():
            rows[-1].setdefault(columns[i].name, []).extend(ws)
    return [r for r in rows if r]


def _by_column(columns: list[Column], words: list[dict[str, Any]]) -> dict[int, list[str]]:
    by_column: dict[int, list[str]] = {}
    for w in sorted(words, key=lambda w: float(w["x0"])):
        by_column.setdefault(column_of(columns, w), []).append(str(w["text"]))
    return by_column


def _dated(columns: list[Column], by_column: dict[int, list[str]]) -> bool:
    """Whether a line has a date where the dates are (a row starts there)."""
    dated = [i for i, c in enumerate(columns) if _kind(c.name) in ("dates", "from")]
    return any(_DATED.search(t) for i in dated for t in by_column.get(i, []))


def rows_as_lines(columns: list[Column], rows: list[dict[str, list[str]]]) -> str:
    """Each row as labelled lines, as tables.py writes them: "Duration: from
    - to" first, then its role and employer, then the other cells. Pure: unit tested."""
    out: list[str] = []
    for row in rows:
        text = {c.name: " ".join(row.get(c.name, [])) for c in columns}
        by_kind: dict[str, str] = {}
        for c in columns:
            k = _kind(c.name) or "other"
            if text[c.name] and k not in by_kind:
                by_kind[k] = text[c.name]
        lines: list[str] = []
        dates = by_kind.get("dates") or " - ".join(x for x in (by_kind.get("from"), by_kind.get("to")) if x)
        if dates:
            lines.append(f"Duration: {dates}")
        if "role" in by_kind:
            lines.append(f"Role: {by_kind['role']}")
        if "org" in by_kind:
            lines.append(f"Organization: {by_kind['org']}")
        lines += [
            f"{_label(c.name)}: {text[c.name]}" for c in columns if _kind(c.name) == "other" and text[c.name]
        ]
        if any(not ln.startswith("Duration:") for ln in lines):
            out.append("\n".join(lines))
    return "\n\n".join(out)


def _label(name: str) -> str:
    """Another column's label as the work-history reader knows it: "Client
    Name" is "Client" (a client, never a title), "Project Name" is "Project"."""
    first = name.split(maxsplit=1)[0].lower().rstrip("s")
    return {"client": "Client", "customer": "Client", "project": "Project"}.get(first, name)


def _row_words(row: Row) -> list[dict[str, Any]]:
    return list(row.words)


def text_work_tables(page: Any, ruled: list[WorkTable]) -> list[WorkTable]:
    """The page's work-history tables drawn without rules (outside the ruled
    ones tables.py found), top to bottom, as labelled text."""
    words = page.extract_words(**word_options(page))
    rows = word_rows(
        [
            w
            for w in words
            if not any(
                t.left - 1 <= w["x0"]
                and w["x1"] <= t.right + 1
                and t.top - 1 <= w["top"]
                and w["bottom"] <= t.bottom + 1
                for t in ruled
            )
        ]
    )
    found: list[WorkTable] = []
    i = 0
    while i < len(rows):
        head = cells(_row_words(rows[i]))
        names = [header_name(t) for _, _, t in head]
        if not is_work_header(names):
            i += 1
            continue
        columns = [Column(n, x0, x1) for (x0, x1, _), n in zip(head, names, strict=True)]
        left, right = span(columns)
        height = median([r.bottom - r.top for r in rows]) or 10.0
        body: list[list[dict[str, Any]]] = []
        end = rows[i].bottom
        j = i + 1
        while j < len(rows) and len(body) < MAX_ROWS:
            words_in = [w for w in rows[j].words if left <= float(w["x0"]) and float(w["x1"]) <= right]
            if not words_in:  # only text beside the table on this line
                j += 1
                continue
            text = " ".join(str(w["text"]) for w in words_in)
            gap = rows[j].top - end
            if gap > 2.5 * height or is_heading(
                text, gap, height, _dated(columns, _by_column(columns, words_in))
            ):
                break
            body.append(words_in)
            end = rows[j].bottom
            j += 1
        text = rows_as_lines(columns, table_rows(columns, body))
        if text:
            found.append(WorkTable(left=left, top=rows[i].top, right=right, bottom=end, text=text))
        i = j
    return found
