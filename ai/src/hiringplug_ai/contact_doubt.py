"""Numbers that may be a phone or not, in formatted CVs made earlier.

HyPlug looks once through every formatted CV already made and takes the
contact details out by itself, with nobody watching. There, a number that
stands in a sentence or a certificate line ("Green Card 0120190101"), that
HyPlug does not know to be the candidate's, with no "+", no word for a phone
near it and no other contact detail beside it, may be a registration's: it
stays, and the CV is listed for a person to look at. In a new CV, or one a
person just edited, it is taken out as ever (contact_details).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .contact_details import LABEL, Known, Span, is_labelled
from .phone_numbers import digits_of, folded

# "Mobile no. is 012...", "Contact Mr Tan at 012...", not "Contact centre agent 012...", "Reach truck".
_BEFORE = re.compile(
    rf"(?<![a-z/])(?:{LABEL}|faks?|fax|bimbit|sms|wa|(?-i:DID)|direct\s+line|(?:hot|care)\s?line)(?![a-z])[^\w\n]*"
    r"(?:(?:no|num(?:ber)?|is|at|on|or|and|info|details|hp|[mho])\b[^\w\n]*){0,3}$"
    r"|(?<![a-z/])(?:call|contact|reach|ring|text|sms|whats\s?app|(?:di)?hubungi)(?![a-z])"
    r"(?!\s*(?:cent(?:re|er)|truck|stacker|crane|lens|book|mining|editor))(?:[^\w\n]{1,3}[^\W\d_]+){0,4}[^\w\n]*$",
    re.I,
)
_AFTER = re.compile(
    r"\s*[(\[,/\-]?\s*(?:h\s?/?\s?p|mobile|hand\s?phone|phone|tel|cell|whats\s?app|wa|bimbit)(?![a-z])"
    r"|\s*\([mho]\)",
    re.I,
)
# "Contact details", "Phone/WhatsApp No": the name of a group of skills that is none.
_OF_REACH = re.compile(
    rf"(?:\W*(?:{LABEL}|details|info(?:rmation)?|personal|and|e-?mail|no|num(?:ber)?)\b)+\W*", re.I
)
_BESIDE = 60  # characters between two details that stand side by side


@dataclass(frozen=True)
class Doubt:
    """What HyPlug knows to be the candidate's: any other number may be in doubt."""

    theirs: Known

    def spans(self, text: str, known: Known, *, beside: bool = False, named: bool = False) -> list[Span]:
        """The numbers of a text that stay. beside: another contact detail
        stands next to it; named: what the text is stands before it (a
        certificate, "CIDB Green Card" and its number apart), so that it need
        not say more than the number."""
        spans = known.spans(text)
        sure = [span for span in spans if self._sure(text, span)]
        if beside or (not named and not _says_more(text, spans)):
            return []
        return [
            (a, b, kind)
            for a, b, kind in spans
            if (a, b, kind) not in sure and not any(_near(text, (a, b), (c, d)) for c, d, _ in sure)
        ]

    def shows_sure(self, texts: list[str], known: Known) -> bool:
        """Whether any of the texts shows a contact detail for certain."""
        return any(self._sure(text, span) for text in texts for span in known.spans(text))

    def _sure(self, text: str, span: Span) -> bool:
        start, end, kind = span
        before, said, after = (folded(t)[0] for t in (text[:start], text[start:end], text[end:]))
        return (
            kind != "phone"
            or "+" in said
            or digits_of(said).startswith("00")
            or self.theirs.has(said)
            or is_labelled(before, said, after)
            or bool(_BEFORE.search(before[-60:]) or _AFTER.match(after))
        )


def of_reach(name: str) -> bool:
    """Whether a group's name says that it is ways to reach someone."""
    return bool(_OF_REACH.fullmatch(name))


def _says_more(text: str, spans: list[Span]) -> bool:
    left, last = "", 0
    for start, end, _ in spans:
        left += text[last:start]
        last = end
    return bool(re.search(r"[^\W_]", left + text[last:]))


def _near(text: str, one: tuple[int, int], other: tuple[int, int]) -> bool:
    between = text[min(one[1], other[1]) : max(one[0], other[0])]
    return len(between) <= _BESIDE and "\n" not in between


def numbers_left(texts: list[str], known: Known) -> frozenset[str]:
    """The digits of the numbers some texts still show."""
    return frozenset(
        digits_of(folded(text[a:b])[0])
        for text in texts
        for a, b, kind in known.spans(text)
        if kind == "phone"
    )


def neighbours(value: Any, at: int | str) -> list[str]:
    """The texts next to one in a list, or in the same entry (a job's names of roles too)."""
    if isinstance(value, list) and isinstance(at, int):
        return [t for t in (value[max(0, at - 1) : at] + value[at + 1 : at + 2]) if isinstance(t, str)]
    if isinstance(value, dict):
        roles = [r for r in value.get("roles") or [] if isinstance(r, dict)]
        cells = [v for k, v in value.items() if k != at and not str(k).startswith("_")]
        cells += [role.get("title") for role in roles]
        return [cell for cell in cells if isinstance(cell, str)]
    return []
