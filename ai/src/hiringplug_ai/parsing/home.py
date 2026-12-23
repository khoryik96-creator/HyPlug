"""The nationality of someone whose whole CV is about one country, though it
states none: only when nothing in it says otherwise."""

from __future__ import annotations

import re

from .calling import calling_countries
from .contacts import DEMONYMS
from .countries import BY_NAME, plain
from .layout import Line
from .particulars import NATIONALITY
from .residence import COUNTRIES, COUNTRY_RE, ELSEWHERE, ELSEWHERE_RE, names_malaysia, residence_choices

_NATIONALITY = re.compile(rf"\b{NATIONALITY}\b", re.I)
_PLUS_CODE = re.compile(r"\+\s?\d{1,3}")
_WORDS = re.compile(r"[^\W_]+")
# Where most who live and work are other countries' citizens.
_GULF = frozenset(["AE", "BH", "KW", "OM", "QA", "SA"])
# Every country's names, looked for with a capital only: not "turkey" or "contact us", a saint a school
# is called after ("St. Helena"), nor a street or an estate ("Holland Road", "Jalan Jordan").
_NAMES = sorted((n for n in BY_NAME if n != "us" and not n.startswith("st ")), key=len, reverse=True)
_ANY_COUNTRY = re.compile(
    r"(?<![\w-])(?<!\bjalan )(?<!\bjln )(?<!\blorong )(?:"
    + "|".join(n.replace(" and ", " (?:and|&) ").replace(" ", r"\W+") for n in _NAMES)
    + r")(?![\w-])"
    r"(?!\s+(?:road|rd|street|st|village|drive|dr|avenue|ave|close|crescent|hill|lane|link|walk)\b)",
    re.I,
)


def _countries_in(text: str) -> set[str]:
    """The countries a line names, its places and phone codes ("?" for a code
    several countries share, or none has)."""
    found = {COUNTRIES[m.group(1).lower()] for m in COUNTRY_RE.finditer(text)}
    found |= {ELSEWHERE[m.group(1).lower()] for m in ELSEWHERE_RE.finditer(text)}
    if names_malaysia(text):
        found.add("MY")
    for m in _ANY_COUNTRY.finditer(plain(text)):
        if m.group()[0].isupper():
            found.add(BY_NAME[" ".join(_WORDS.findall(m.group().lower().replace("&", "and")))])
    for m in _PLUS_CODE.finditer(text):
        codes = calling_countries(m.group())
        found |= codes if len(codes) == 1 else {"?"}
    return found


# A status that says the person is not (or not only) a citizen where they live:
# a permanent resident, or on a pass, permit or visa ("Dependant's Pass", "S
# Pass", "EP holder"). Written anywhere, even in a duty ("Processed Employment
# Pass renewals"), it stops the guess: no guess is better than a wrong one.
# "PR" and "EP" count only in capitals and as a status: labelled or on their
# own ("Status: PR", "EP (Singapore)"), held ("PR holder"), and PR after a
# country or its code ("Singapore PR", "MY PR"); not "PR campaigns", "PR
# Executive" or "Public Relations (PR)".
_PLACE_WORDS = "|".join(sorted(map(re.escape, {*COUNTRIES, *DEMONYMS}), key=len, reverse=True))
_CODES = "|".join(sorted({*COUNTRIES.values(), "UK"}))  # "MY PR", "SG PR"
_NOT_A_CITIZEN = re.compile(
    r"(?i:\bpermanent\s+residen(?:t|ce|cy)\b|\b(?:employment|dependant|dependent|work|student|residence|"
    r"resident|long[- ]term\s+visit)(?:['\u2019]?s)?\s+pass\b"
    r"|\b(?:work|working|residence|resident|employment)\s+(?:permit|visa)\b|\bvisa\s*(?:status|holder|type)\b)"
    r"|\bS[\s-]?(?:Pass|PASS)\b|(?:^|[:：]\s*)(?:PR|EP)\b(?!\s*[A-Za-z&]|-\w)|\b(?:PR|EP)\s+(?i:holder|status)\b"
    r"|\b(?:(?i:" + _PLACE_WORDS + r")|" + _CODES + r")\s*\(?PR\b"
)


def home_country(
    lines: list[Line],
    residence: tuple[str, str] | None,
    location: tuple[str, str] | None,
    phone: tuple[str, str] | None,
) -> tuple[str, str] | None:
    """The country a CV that does not state a nationality is all about: where
    the person lives, when every country the CV names, place by place and in
    its phone numbers, is that one, named on two lines or more (lived,
    studied and worked in India: Indian). Someone who has lived or worked in
    another country, or whose CV says little, is not guessed; nor is one whose
    address and phone do not say it too: "City: Jeddah", "Country: Saudi
    Arabia" is where many people live who are not Saudi, as in all the Gulf."""
    if not residence or residence[0] in _GULF:
        return None
    if any(_NATIONALITY.search(x.text) or _NOT_A_CITIZEN.search(x.text) for x in lines):
        return None  # a nationality or a status written, though HyPlug cannot read it
    code, named = residence[0], []
    if all(c.value != code for c in residence_choices(lines, location, phone, fields=False)):
        return None
    for line in lines:
        found = _countries_in(line.text)
        if found - {code}:
            return None
        if found:
            named.append(line.text)
    said = [m for text in named if (m := COUNTRY_RE.search(text)) and COUNTRIES[m.group(1).lower()] == code]
    return (code, said[0].group(1)) if said and len(named) > 1 else None
