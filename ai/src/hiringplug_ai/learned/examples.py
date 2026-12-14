"""A reviewed CV as training numbers: each value the reader could give each
field, its features (features.py), whether it is what the candidate holds
now, and whether it is the fixed rules' choice.

The CV is read by the same code as any reading (parsing.read_people, the
rules alone), so the numbers are those a reading sees. Values are compared
as the server compares readings (Go's SameReading): a name's words in any
order and case, an email in any case, a phone's digits with or without its
country code, a location with or without a country the other leaves out,
anything else ignoring case and spacing. Only numbers leave:
never the CV's text, a value or a name.
"""

from __future__ import annotations

import re

from ..contracts import CvReaderExample
from ..parsing import read_people
from ..parsing.layout import read_lines
from ..parsing.location import is_country
from .features import FIELDS, vector
from .train import Row

_NAME_WORDS = re.compile(r"[^\W_]+(?:'[^\W_]+)*")
_SPACES = re.compile(r"\s+")
# Typographic quotes, dashes and the minus sign as plain ones (as Go's quote.Prepare).
_TYPOGRAPHIC = str.maketrans(
    {chr(c): "'" for c in (0x2018, 0x2019)}
    | {chr(0x201C): '"', chr(0x201D): '"'}
    | {chr(c): "-" for c in (0x2013, 0x2014, 0x2212)}
)


def _digits(text: str) -> str:
    return "".join(c for c in text if c.isdigit())


def same_reading(field: str, a: str, b: str) -> bool:
    if field == "fullName":
        return sorted(_NAME_WORDS.findall(a.lower())) == sorted(_NAME_WORDS.findall(b.lower()))
    if field == "email":
        return a.strip().lower() == b.strip().lower()
    if field == "phone":
        x, y = _digits(a), _digits(b)
        if x == y:
            return bool(x)
        x, y = sorted((x.lstrip("0"), y.lstrip("0")), key=len)
        return len(x) >= 8 and y.endswith(x)
    plain = _SPACES.sub(" ", a.translate(_TYPOGRAPHIC).lower()).strip()
    other = _SPACES.sub(" ", b.translate(_TYPOGRAPHIC).lower()).strip()
    return plain == other or (field == "location" and _same_place(plain, other))


def _same_place(a: str, b: str) -> bool:
    """One place with a country the other leaves out ("Shah Alam, Selangor"
    is "Shah Alam, Selangor, Malaysia": corrected before the reader added
    countries), as Go's samePlace."""
    a, b = sorted((a, b), key=len)
    rest = b.removeprefix(a) if a and b.startswith(a) else ""
    return rest.startswith(",") and is_country(rest[1:].strip())


def rows_of(example: CvReaderExample) -> dict[str, list[Row]]:
    """The example's rows by field (a field the candidate holds nothing for: none)."""
    lines = read_lines(example.text)
    pick = read_people(lines, example.fileName)
    right = example.right.model_dump(exclude_none=True)
    out: dict[str, list[Row]] = {}
    for field in FIELDS:
        holds = right.get(field)
        seen = pick.seen.get(field)
        if holds is None or seen is None or not seen.choices:
            continue
        holds = str(getattr(holds, "value", holds))
        out[field] = [
            Row(
                group=example.group,
                label=holds != "none" and same_reading(field, c.value, holds),
                fixed=i == 0,
                features=[round(v, 5) for v in vector(field, i, seen.choices, lines, seen.context)],
            )
            for i, c in enumerate(seen.choices)
        ]
    return out
