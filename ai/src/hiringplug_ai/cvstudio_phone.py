"""The phone a formatted CV's data names as the candidate's: theirs, or an
amount, a code or a registration number that CV Studio took for it. And what of
that data the Word template prints."""

from __future__ import annotations

import re
from typing import Any

from .contact_details import LABEL, Known, is_coded, shows_phone
from .phone_numbers import digits_of, folded, number_of

# The candidate's own details, kept in the data and printed nowhere.
KEPT = frozenset(["name", "email", "phone", "linkedin", "address"])


def printed(value: Any, *, candidate: bool = False) -> list[str]:
    """The texts of a CV's data that the template prints."""
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [text for item in value for text in printed(item)]
    if isinstance(value, dict):
        return [
            text
            for k, v in value.items()
            if not str(k).startswith("_") and not (candidate and k in KEPT)
            for text in printed(v, candidate=k == "candidate")
        ]
    return []


def no_phone_made_up(cv: dict[str, Any], *, given: dict[str, Any], source: str) -> None:
    """In a CV that names no phone CV Studio takes the first long number for
    it, an amount or a code too ("RM 50 000 000"): kept only when the CV shows
    it as a phone number or among their details, else that figure would be
    taken out of the work."""
    candidate, ai = cv.get("candidate"), given.get("candidate")
    if not isinstance(candidate, dict) or (isinstance(ai, dict) and str(ai.get("phone") or "").strip()):
        return
    phone = str(candidate.get("phone") or "")
    if phone and number_of(phone) not in Known.of(source=source).phones and not _among_details(phone, source):
        candidate["phone"] = ""


_OF_WORK = re.compile(
    r"(?:\b(?:rm|myr|usd|sgd|idr|rp|php|inr|rs|hkd|aud|gbp|eur|rmb|cny|iso|pi|no|licen[cs]e|cert\w*|ref|patent|"
    r"budget|worth|of|by|to|the|processed)\b|[$€£¥₱₹#])[.:]?\s*$",
    re.I,
)
# "81234567 records", "3000 5000 kVA units": of something, but not "9123 4567 dana.lim@example.com".
_COUNTED = re.compile(
    r"\s?%|\s+(?:[a-z]{3,}(?![\w.]*@)|(?i:k?va|[km]?w|[km]g|k?m|psi|hz|rpm|bbl|pax|units?)\b)"
)
_TOP = 12  # lines: the name, the address, how to reach them


def _among_details(phone: str, source: str) -> bool:
    """Whether a number stands where a CV gives the candidate's own: at the
    top, beside the email, or after a word for a phone; not an amount, a code
    or a count there ("RM 50 000 000", "50 000 000 records")."""
    digits = re.sub(r"\D", "", phone)
    if number_of(phone) is None:
        return False
    written = re.compile(r"(?<!\d)" + r"\D{0,4}".join(digits) + r"(?!\d)")
    for i, line in enumerate(folded(source)[0].splitlines()):
        if not (m := written.search(line)):
            continue
        before, after = line[: m.start()], line[m.end() :]
        coded = is_coded(before[-40:], bare=phone.isdigit()) or re.match(r"-[A-Z]{1,2}\d", after)
        if coded or _OF_WORK.search(before) or _COUNTED.match(after):
            continue
        if i < _TOP or "@" in line or re.search(rf"(?<![a-z]){LABEL}(?![a-z])", before, re.I):
            return True
    return False


def phone_sure(cv: dict[str, Any], reach: dict[str, Any]) -> dict[str, Any]:
    """A CV kept from before 1.254.5 may have an amount for its phone, taken as
    above: that is left out of what is known to be theirs, unless it is written
    as only a phone is or HyPlug has it as theirs (``reach``)."""
    candidate = cv.get("candidate")
    phone = str(candidate.get("phone") or "") if isinstance(candidate, dict) else ""
    if not phone or Known.of({"phone": phone}).phones <= Known.of(reach).phones:
        return cv
    if shows_phone(phone) and not _a_code_in(cv, phone):
        return cv
    return {**cv, "candidate": {**cv["candidate"], "phone": ""}}


def _a_code_in(cv: dict[str, Any], phone: str) -> bool:
    """Whether the CV prints that number as a code: "CIDB Green Card No: 0120190101"."""
    written = re.compile(r"(?<!\d)" + r"\D{0,3}".join(digits_of(phone)) + r"(?!\d)")
    return any(
        m and not Known().spans(text) for text in printed(cv) for m in [written.search(folded(text)[0])]
    )
