"""The steps before an offer in the AI's answer (benefits_answer.py): whether
the client asks for each. A yes in any part of a long text stands. A no only
stands when the text says it: the AI answers "false" too for a step it simply
did not find, and a "No" the client never gave would be saved as theirs. A no
the text names but does not clearly say is told to the recruiter, never
dropped quietly. Pure: unit tested.
"""

from __future__ import annotations

import re

from .benefits_parts import words

_I = re.IGNORECASE
# What a step is called in a client's text, by what its label says (the agency writes its own labels).
_CALLED = [
    (r"reference", r"references?\b|referees?\b|rujukan"),
    (r"background", r"background|criminal (?:record|check|history)|police (?:check|clearance)|vetting"),
    (
        r"health|medical",
        r"(?:medical|health)\s+(?:check|exam\w*|screening|test|report)|check-?ups?\b|drug (?:test|screen)\w*|"
        r"pemeriksaan (?:kesihatan|perubatan)",
    ),
    (r"pay\s?slip|salary slip", r"(?:pay|salary|bonus)\s?slips?|slip gaji|proof of (?:income|salary)"),
    (
        r"nric|passport|identity",
        r"\bNRIC|passports?|\bmykad|identity (?:card|document)s?|right[- ]to[- ]work",
    ),
    (
        r"education|certificate|degree",
        r"(?:academic|education\w*|degree|diploma|school)\s+(?:certificates?|transcripts?|qualifications?)|"
        r"degrees?\b|diplomas?\b|transcripts?\b|\bsijil|"
        r"(?<!medical )(?<!birth )(?<!marriage )certificates?\b",
    ),
]
_NO = (
    r"(?:\bno\b|\bnot\b|\bnever\b|\bwithout\b|\bwaived?\b|n't\b|\btidak\b|\btiada\b|\btanpa\b|\bnone\b|\bnil\b|"
    r"\bn/a\b|[\u2717\u2718\u274c\u2715\u2716])"
)
_CROSSED = r"\s*[:|\-\u2013]\s*x\s*(?=$|[|;,\n])"  # "Reference check | x"
_GENERAL = ("check", "checks", "process", "highest", "steps")


def _names(step: str) -> str:
    """What the text may call a step: by its label's kind, else by the label's own words."""
    for says, called in _CALLED:
        if re.search(says, step, _I):
            return f"(?:{called})"
    own = [w for w in words(step) if len(w) >= 5 and w not in _GENERAL] or words(step)
    return rf"\b(?:{'|'.join(re.escape(w) for w in own)})"


def denied(step: str, text: str) -> bool:
    """Whether the text says a hiring step is not done: a no, or a cross, beside its name."""
    named = _names(step)
    beside = rf"{_NO}[^.;\n]{{0,60}}{named}|{named}[^.;\n]{{0,60}}{_NO}|{named}[^.;:|\n]{{0,30}}{_CROSSED}"
    return bool(re.search(beside, text, _I | re.MULTILINE))


def applied(step: str, said: list[bool], text: str) -> tuple[bool | None, str | None]:
    """Whether a step is done (None: not known), from what each part of the text was answered with, and
    what to tell the recruiter of a no that is not sure."""
    if True in said:
        return True, None
    if not said:
        return None, None
    if denied(step, text):
        return False, None
    if re.search(_names(step), text, _I):
        return None, f"{step} was read as not done, but the text does not clearly say so: check it"
    return None, None
