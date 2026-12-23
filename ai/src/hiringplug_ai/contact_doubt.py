"""Numbers that may be a phone or not, in formatted CVs made earlier.

HyPlug looks once through every formatted CV already made and takes the
contact details out by itself, with nobody watching. There, a number that
stands in a sentence or a certificate line ("Green Card 0120190101"), that
HyPlug does not know to be the candidate's, with no "+", no word for a phone
near it and no other contact detail beside it, may be a registration's: it
stays, and the CV is listed for a person to look at. In a new CV, or one a
person just edited, it is taken out as ever (contact_details).

A number written with no "+" and no 0 in front ("9553 9081", "60125539081")
that HyPlug does not know is not found at all there, as any figure looks so.
Of a CV made earlier a person is told of one that may be to call (``to_call``);
it goes only from beside an email or another sure detail (``Doubt.beside``).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .contact_details import LABEL, Known, Span, from_to, is_coded, is_labelled
from .cvstudio_phone import COUNTED
from .phone_numbers import digits_of, folded, may_be_dates, number_of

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

# ---------------------------------------------------------------- "9553 9081": a number, or any figure
# "018 to 9623746" is how CV Studio writes one with a dash.
_PLAIN = re.compile(r"(?<![\w.,/+\-])\(?\d(?:(?:[ .\-()]{0,3}| to )\d){7,12}(?![\w%]|[.,/\-]\d)")
_AMOUNT = re.compile(r"\d{1,3}(?:[ .]\d{3}){2,}")  # "50 000 000"
_PLACES = (
    r"singapore|sg|hong\s?kong|hk|malaysia|my|china|cn|india|in|indonesia|id|philippines|ph|thailand|th|vietnam|"
    r"vn|usa?|uk|local|overseas"
)
# "My number is", "Second line:", "SG:", "(M)", "Bengaluru, India -", "me on".
_FOR_CALLS = re.compile(
    rf"(?<![\w/&'])(?:(?:(?:my|home|house|office|rumah|pejabat|personal|second|other|alternat\w+|new|best|"
    rf"emergency|{_PLACES})[ \t]*(?:number|nombor|line|no\b\.?)|me|saya)[ \t]*(?:is|at|on|di|ialah|adalah)?"
    rf"|(?:home|house|office|rumah|pejabat|(?-i:SG|HK|MY|CN|IN|ID|PH|TH|VN|US|UK)|singapore|hong\s?kong|india|china)"
    r"|[mhptcow](?=[ ]?[):.]))[ ]?\)?[ \t]*[:.\-]?[ \t]*$"
    r"|(?:^|[|;,\n])\W*(?:number|nombor|no|num)\b\.?\s*:?\s*$"
    r"|(?:致电|致電|拨打|撥打|号码|號碼)(?:是|为|為)?\s*:?\s*$",
    re.I,
)
_PLACE_AFTER = re.compile(rf"\s*[(\[]\s*(?:{_PLACES})\s*[)\]]", re.I)
# "9553 9081 anytime" is to call, "9553 9081 records" a count.
_CALL_WHEN = re.compile(
    r"\s+(?:any\s?time|only|after|before|for|if|when|from|during|between|preferred|thanks)\b"
)
_FIELD_ENDS = r"[|;,、/\n\t•·]"
_ONLY_BETWEEN = re.compile(rf"(?:[\s|;,/•·:()\-]|(?<![a-z])(?:{LABEL}|or|and|no|e-?mail)(?![a-z])\.?)*", re.I)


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

    def beside(self, text: str, known: Known) -> list[Span]:
        """The plain numbers with nothing but a mark or a label between them
        and a sure detail: "dana.lim@example.com 9553 9081" is one line of them."""
        sure = [span for span in known.spans(text) if self._sure(text, span)]
        return [
            (a, b, "phone")
            for a, b in (_plain_numbers(text, known) if sure else [])
            if any(_ONLY_BETWEEN.fullmatch(text[min(b, d) : max(a, c)]) for c, d, _ in sure)
        ]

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


def _plain_numbers(text: str, known: Known) -> list[tuple[int, int]]:
    """The numbers of a phone's length and first figures that ``known`` does
    not find: no amount, count or document's number."""
    plain, at = folded(text)
    found = [(at[a], at[b]) for a, b in (m.span() for m in _PLAIN.finditer(plain)) if _may_call(plain, a, b)]
    spans = known.spans(text) if found else []
    return [(a, b) for a, b in found if not any(a < d and c < b for c, d, _ in spans)]


def _may_call(plain: str, start: int, end: int) -> bool:
    said, after = plain[start:end], plain[end:]
    return (
        number_of(said) is not None
        and not (_AMOUNT.fullmatch(said) or from_to(said))
        and not is_coded(plain[max(0, start - 40) : start], bare=said.isdigit())
        and (not COUNTED.match(after) or bool(_CALL_WHEN.match(after)))
    )


def to_call(text: str, known: Known, *, cell: bool = False) -> bool:
    """Whether a text shows a plain number that may be one to call, for a
    person to look at: after a phone's words ("WhatsApp me on 9553 9081",
    "SG:"), beside the candidate's name, or with nothing else in its field.
    cell: a company's or a role's, where it is one at the end too ("Tan Mei Ling 9876 5432")."""
    for a, b in _plain_numbers(text, known):
        before, said, after = (folded(t)[0] for t in (text[:a], text[a:b], text[b:]))
        if re.search(r"\bhp\s*$", before, re.I) and said[0] not in "689":
            continue  # "HP 5406 5412" is a switch
        name = "|".join(map(re.escape, known.names)) or r"(?!)"
        # "HS code 8517.12.0000, 8471.30.1000": with dots it needs a word.
        alone = not ("." in said or may_be_dates(said)) and bool(
            re.search(rf"(?:^|{_FIELD_ENDS})\W*$", before) and re.match(rf"\W*(?:$|{_FIELD_ENDS})", after)
        )
        if (
            _BEFORE.search(before[-60:])
            or _AFTER.match(after)
            or _FOR_CALLS.search(before[-60:])
            or _PLACE_AFTER.match(after)
            or re.search(rf"(?<![a-z])(?:{name})[\s,:(\-|/]*$", before, re.I)
            or re.match(rf"[\s,:)\-|/]*(?:{name})(?![a-z])", after, re.I)
            or alone
            or (cell and not after.strip(" )"))
        ):
            return True
    return False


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
