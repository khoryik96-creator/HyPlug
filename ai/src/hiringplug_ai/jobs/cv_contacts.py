"""The name, email and phone, read by the rules and by the AI, compared.

Whenever the AI reads a CV's work history it is asked for the candidate's
full name, email and phone too, in the same question (no extra call). Each
must be copied from the CV (checked here, and again by Go). Where the rules
found nothing, the AI's reading fills the field. Where the two agree (a name
in another case or order, a phone with or without its country code), the
rules' reading stands. Where they differ, the rules' reading stays the
field's value and the AI's goes beside it (readTwoWays): Go checks both
against the CV and Review details shows the field amber, "Read two ways:
check", with both readings.
"""

from __future__ import annotations

import re
from typing import Any

from ..contracts import ParsedProfile, SourcedText, TwoWayField, TwoWayReading

FIELDS = ("fullName", "email", "phone")
SUFFIX = "+ai-contacts"

_SPACES = re.compile(r"\s+")
_NAME_WORDS = re.compile(r"[^\W_]+(?:'[^\W_]+)*")
_TYPOGRAPHIC = str.maketrans(
    {"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-", "\u2212": "-"}
)


def _plain(text: str) -> str:
    return _SPACES.sub(" ", text.translate(_TYPOGRAPHIC).lower()).strip()


def quoted(value: Any, source: str) -> SourcedText | None:
    """The AI's value as CV text, when the CV has it (case and spacing aside)."""
    if not isinstance(value, str):
        return None
    text = _SPACES.sub(" ", value).strip(" ,;|·")
    if not text or len(text) > 300 or _plain(text) not in source:
        return None
    return SourcedText(value=text, quote=text)


def _digits(text: str) -> str:
    return "".join(c for c in text if c.isdigit())


def same(field: str, a: str, b: str) -> bool:
    """Two readings that say the same (as Go's SameReading)."""
    if field == "fullName":
        return sorted(_NAME_WORDS.findall(a.lower())) == sorted(_NAME_WORDS.findall(b.lower()))
    if field == "email":
        return a.strip().lower() == b.strip().lower()
    x, y = _digits(a), _digits(b)
    if x == y:
        return True
    x, y = sorted((x.lstrip("0"), y.lstrip("0")), key=len)
    return len(x) >= 8 and y.endswith(x)


def reconcile(
    profile: ParsedProfile, answer: dict[str, Any], text: str, sure: frozenset[str] = frozenset()
) -> ParsedProfile:
    """The profile with the AI's contacts compared with the rules' readings
    (those the learned scorer is sure of, `sure`, are not compared)."""
    raw = answer.get("contacts")
    if not isinstance(raw, dict):
        return profile
    source = _plain(text)
    p = profile.model_copy(deep=True)
    two_ways: list[TwoWayReading] = list(p.readTwoWays or [])
    changed = False
    for field in FIELDS:
        if field in sure:
            continue
        ai = quoted(raw.get(field), source)
        if ai is None:
            continue
        rules: SourcedText | None = getattr(p, field)
        if rules is None:
            setattr(p, field, ai)  # the rules found nothing: the AI's reading fills it
            changed = True
        elif not same(field, rules.value, ai.value) and all(t.field.value != field for t in two_ways):
            two_ways.append(TwoWayReading(field=TwoWayField(field), other=ai))
            changed = True
    if not changed:
        return profile
    p.readTwoWays = two_ways or None
    p.parser = f"{profile.parser}{SUFFIX}"
    return p


# The work-history question's parts that ask for the contacts (cv_history.TASK).
_ASKED = {"fullName": "name", "email": "email", "phone": "phone"}
_BLOCK = re.compile(r'  "contacts": \{\n(?:    "\w+": "[^"\n]*",?\n)+  \},\n')
_KEY_LINE = re.compile(r'    "(\w+)": ("[^"\n]*"),?\n')
_OWN_RULE = re.compile(r"- The email and phone are the candidate's own:[^\n]*\n[^\n]*\n")


def asking_only(task: str, sure: frozenset[str]) -> str:
    """The work-history question without the contacts the learned scorer is
    sure of (1.194.0): those are not double-checked. Asked for all of them,
    the question is word for word as before (an answer kept for it still serves)."""
    keep = [f for f in FIELDS if f not in sure]
    if len(keep) == len(FIELDS):
        return task
    words = [_ASKED[f] for f in keep]
    ask = ", ".join(words[:-1]) + (" and " if len(words) > 1 else "") + words[-1] if words else ""
    task = task.replace(
        ", and\ncopy the candidate's own name, email and phone.",
        f", and\ncopy the candidate's own {ask}." if ask else ".",
    )

    def block(m: re.Match[str]) -> str:
        found = {k: v for k, v in _KEY_LINE.findall(m.group(0)) if k in keep}
        if not found:
            return ""
        lines = [f'    "{k}": {v}' for k, v in found.items()]
        return '  "contacts": {\n' + ",\n".join(lines) + "\n  },\n"

    task = _BLOCK.sub(block, task)
    if "email" not in keep and "phone" not in keep:
        task = _OWN_RULE.sub("", task)
    return task
