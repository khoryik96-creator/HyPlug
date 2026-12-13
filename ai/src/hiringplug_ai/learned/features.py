"""What the learned scorer sees of a value the reader could give: numbers only.

Layout and format clues: where the value is (its line, the section, near
the top), how it is written (case, words, a label before it such as
"Nationality:" or "Mobile:"), what the rules found (their order, overlap
with the email's name), and how many other values there were. Never the
words or names themselves: two CVs alike but for the person's name, email
or numbers give the same features (a test checks this), so the weights
learned from them are numbers that hold no one's details.

Raise FEATURES when the list changes: weights learned for another list are
not used (the worker reads with the rules alone until they are learned again).
"""

from __future__ import annotations

import re
from collections.abc import Sequence

from ..parsing.choice import Choice
from ..parsing.layout import Line, heading_key

FEATURES = "features@1"
FIELDS = ("fullName", "email", "phone", "location", "nationality", "residenceCountry", "workPass")
# Fields whose likeliest value may still be no one's: a pass named in a duty is not held.
MAY_BE_NONE = frozenset(["workPass"])

COMMON = (
    "rules_choice",
    "rank",
    "tier",
    "choices",
    "top5",
    "header",
    "depth",
    "before_headings",
    "personal_section",
    "experience_section",
    "education_section",
    "skills_section",
    "other_section",
    "line_words",
    "line_separators",
    "line_share",
    "repeated",
)
# The clues each field's rules give (parsing/*: Choice.clues), then its own (_own).
CLUES: dict[str, tuple[str, ...]] = {
    "fullName": (
        "overlap",
        "under_label",
        "two_lines",
        "whole_line",
        "words",
        "particle",
        "single",
        "caps",
    ),
    "email": ("labelled", "at", "free_mail", "local_digits", "local_in_file"),
    "phone": (
        "labelled",
        "label_above",
        "mobile_label",
        "other_label",
        "later_on_line",
        "plus",
        "digits",
        "my_mobile",
    ),
    "location": ("labelled", "titled", "postcode", "country", "parts"),
    "nationality": ("citizenship", "at", "lives_there"),
    "residenceCountry": ("from_location", "labelled", "from_phone", "mobile_shape", "stated_nationality"),
    "workPass": ("labelled", "duty", "rp_t", "spouse", "pr"),
}
NAMES: dict[str, tuple[str, ...]] = {f: COMMON + CLUES[f] for f in FIELDS}

_PERSONAL = re.compile(r"\b(?:personal|particulars|contact|contacts|peribadi|details|information|about)\b")
_SEPARATORS = re.compile(r"[|•·\t]")
# Mail services anyone signs up to: a person's address, not an employer's.
_FREE_MAIL = re.compile(
    r"@(?:gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|proton|protonmail|aol|mail)\.",
    re.I,
)
_MY_MOBILE = re.compile(r"^(?:\+?60|0)?1\d")


def _heading_above(lines: Sequence[Line], at: int) -> str:
    for n in range(min(at, len(lines) - 1), -1, -1):
        if lines[n].heading:
            return heading_key(lines[n].text)
    return ""


def _common(choice: Choice, rank: int, choices: Sequence[Choice], lines: Sequence[Line]) -> list[float]:
    line = lines[choice.line] if 0 <= choice.line < len(lines) else Line("", "")
    above = _heading_above(lines, choice.line)
    personal = bool(above) and bool(_PERSONAL.search(above))
    section = line.section
    text = line.text or choice.quote
    return [
        float(rank == 0),
        min(rank, 5) / 5,
        min(choice.tier, 4) / 4,
        min(len(choices), 6) / 6,
        float(choice.line < 5),
        float(choice.line < 12),
        min(choice.line, 60) / 60,
        float(section == ""),
        float(personal),
        float(section == "experience"),
        float(section == "education"),
        float(section == "skills"),
        float(section == "other" and not personal),
        min(len(text.split()), 15) / 15,
        float(bool(_SEPARATORS.search(text))),
        min(len(choice.quote) / max(len(text), 1), 1.0),
        min(sum(1 for c in choices if c.value.lower() == choice.value.lower()) - 1, 3) / 3,
    ]


def _letters(text: str) -> list[str]:
    return re.findall(r"[a-z]{3,}", text.lower())


def _own(field: str, choice: Choice, context: dict[str, str]) -> dict[str, float]:
    """The field's own clues: the value's shape, checked against what the CV says elsewhere."""
    if field == "email":
        local = choice.value.split("@")[0]
        file_letters = "".join(_letters(context.get("file", "")))
        runs = _letters(local)
        return {
            "free_mail": float(bool(_FREE_MAIL.search(choice.value))),
            "local_digits": sum(c.isdigit() for c in local) / max(len(local), 1),
            "local_in_file": float(bool(runs) and any(r in file_letters for r in runs)),
        }
    if field == "phone":
        digits = re.sub(r"\D", "", choice.value)
        return {
            "plus": float(choice.value.startswith("+")),
            "digits": min(len(digits), 16) / 16,
            "my_mobile": float(bool(_MY_MOBILE.match(re.sub(r"[\s()-]", "", choice.value)))),
        }
    if field == "nationality":
        return {"lives_there": float(choice.value == context.get("residence"))}
    if field == "residenceCountry":
        return {"stated_nationality": float(choice.value == context.get("nationality"))}
    return {}


def vector(
    field: str, rank: int, choices: Sequence[Choice], lines: Sequence[Line], context: dict[str, str]
) -> list[float]:
    """The features of choices[rank] for field, in NAMES[field]'s order."""
    choice = choices[rank]
    clues = {**choice.clues, **_own(field, choice, context)}
    return _common(choice, rank, choices, lines) + [float(clues.get(k, 0.0)) for k in CLUES[field]]
