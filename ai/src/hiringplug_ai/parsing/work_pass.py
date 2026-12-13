"""A pass the CV says its candidate holds: the evidence for a work authorization.

A Residence Pass-Talent (RP-T), a spouse's or dependant's pass, or permanent
residency, as the server has read them from a CV since 1.40 (Go's
candidates/work_auth_suggestion.go: the same words, the same order). Each
mention is a choice; the rules take the first in that order. A pass named
in a duty ("Processed Dependant's Pass renewals for staff") is not the
candidate's: the learned scorer (learned/) can tell, from where and how it
is written, and then gives none. Only what the CV states: never guessed.
"""

from __future__ import annotations

import re

from .choice import Choice, first, ordered
from .layout import Line

# basis -> what names it (Go: cvRPT, cvSpouse, cvPR), in the order the server checks them.
PASSES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("rp_t", re.compile(r"\bRP[- ]?T\b|residence pass[- ]talent", re.I)),
    (
        "spouse_visa",
        re.compile(
            r"\bspouse(?:'s)? (?:visa|pass)\b|\bdependant(?:'s)? pass\b|\bdependent(?:'s)? pass\b"
            r"|long[- ]term social visit pass|\bLTSVP\b",
            re.I,
        ),
    ),
    ("permanent_resident", re.compile(r"\bpermanent resident\b|\bPR (?:holder|status)\b", re.I)),
)
BASES = tuple(b for b, _ in PASSES)
# A label before it ("Visa status:", "Work permit:", "Pass:"): the candidate's own.
_LABEL = re.compile(
    r"(?i)\b(?:visa|pass|permit|status|residency|residence|citizenship|nationality|eligibility)\b[^:：]{0,20}[:：]"
)
# A duty's first word ("Processed ...", "Handled ..."): work done, not a pass held.
_DUTY = re.compile(
    r"(?i)^\W*(?:processed|processing|handled|handling|managed|managing|assisted|assisting|coordinated|"
    r"coordinating|prepared|preparing|applied|applying|submitted|liaised|liaising|renewed|renewing|"
    r"advised|advising|responsible|oversaw|administered|administering|supported|supporting)\b"
)


def work_pass_choices(lines: list[Line]) -> list[Choice]:
    out: list[Choice] = []
    for tier, (basis, pattern) in enumerate(PASSES):
        for n, line in enumerate(lines):
            for m in pattern.finditer(line.text):
                clues = {
                    "labelled": float(bool(_LABEL.search(line.text[: m.start()]))),
                    "duty": float(bool(_DUTY.match(line.text))),
                    "rp_t": float(basis == "rp_t"),
                    "spouse": float(basis == "spouse_visa"),
                    "pr": float(basis == "permanent_resident"),
                }
                out.append(Choice(basis, m.group(0), n, tier, clues))
    return ordered(out)


def work_pass(lines: list[Line]) -> tuple[str, str] | None:
    """The rules' choice: the first mention, in the server's order."""
    return first(work_pass_choices(lines))
