"""Contact details and personal facts: email, phone, LinkedIn, nationality
and notice period (where someone lives: location.py).

Rules come from Kano's CV scanner, where each was added after a real CV broke
the simpler version (noted next to the rule).
"""

from __future__ import annotations

import re

from .choice import Choice, first, ordered
from .countries import nationality_named
from .layout import Line, heading_key
from .particulars import NATIONALITY, family_lines, of_a_relative, values_under

EMAIL_RE = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.IGNORECASE)
LINKEDIN_RE = re.compile(
    r"(?:https?://)?(?:[a-z]{2,3}\.)?(?:linkedin\.com/(?:in|pub)/[^\s)|,;]+|lnkd\.in/[^\s)|,;]+)", re.I
)
URL_RE = re.compile(r"(?:https?://|www\.)\S+|\S+\.(?:com|net|org|io|my|sg)/\S*", re.IGNORECASE)
# [ \t] rather than \s: a phone match must not cross a line ("...-123\n0122223333"
# was once read as "123 0122223333"). {6,} so 8-digit Singapore mobiles match.
PHONE_RE = re.compile(r"\+?\(?\d[\d \t().-]{6,}\d")
PHONE_LABEL_RE = re.compile(
    r"(?:tel(?:ephone)?|mobile|hp|h/p|handphone|phone|contact(?:\s*(?:no|number))?|no\.?\s*tel)\b[^\d+]{0,12}",
    re.I,
)
YEAR_RANGE_RE = re.compile(r"\b(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:19|20)\d{2}\b", re.IGNORECASE)


def mask(text: str, pattern: re.Pattern[str]) -> str:
    """Blank out matches, keeping positions, so later patterns do not read inside them."""
    return pattern.sub(lambda m: " " * len(m.group(0)), text)


# A referee's details are never the candidate's. Their heading, and words that
# name one on a line of its own ("Referee: Mr Lim, lim@...").
REFEREE_HEADINGS = frozenset(
    [
        "references",
        "reference",
        "referees",
        "referee",
        "rujukan",
        "character references",
        "professional references",
        "work references",
        "references available upon request",
    ]
)
# A line labelled as a referee's ("Referee: Mr Lim, ..."), not one that only
# mentions refereeing ("Certified Football Referee").
_REFEREE_WORD = re.compile(r"^\W*(?:referees?|references?|rujukan)\s*(?:\d+\s*)?[:：-]", re.I)
# A references section with no referee in it ("Available upon request").
_ON_REQUEST = re.compile(r"\b(?:up)?on\s+request\b", re.I)
# A referee takes a few lines (name, title, company, email, phone); a section
# runs at most this long, so a contact block after it, under a heading the
# reader does not know, is the candidate's again.
_REFEREES_AT_MOST = 12
# Words of headings a references section ends at, when the layout reader does
# not know the heading ("PERSONAL PARTICULARS & PREFERENCES"); a referee's
# name in capitals ("MR TAN AH KOW") has none of them.
_HEADING_WORDS = frozenset(
    [
        "personal",
        "particulars",
        "details",
        "contact",
        "contacts",
        "information",
        "preferences",
        "skills",
        "education",
        "experience",
        "languages",
        "profile",
        "profiles",
        "summary",
        "websites",
        "portfolio",
        "interests",
        "hobbies",
        "certifications",
        "awards",
        "declaration",
        "additional",
        "employment",
    ]
)


def starts_section(line: Line) -> bool:
    """A heading: one the layout reader knows, or a short line naming a part
    of a CV ("PERSONAL PARTICULARS & PREFERENCES", "Contact Me"), in any case,
    with no digits or "@" (a referee's line has them)."""
    if line.heading:
        return True
    text = line.text.strip()
    words = heading_key(text).split()
    if not words or any(c.isdigit() or c == "@" for c in text):
        return False
    known = any(w in _HEADING_WORDS for w in words)
    return known and (len(words) <= 3 or (line.text.isupper() and len(words) <= 6))


def referee_lines(lines: list[Line]) -> set[int]:
    """The lines about referees: under a References heading until the next
    section (or a dozen lines, or at once when they are "on request"), and
    lines labelled as a referee's."""
    out: set[int] = set()
    left = 0  # lines of a references section still to come
    for n, line in enumerate(lines):
        if starts_section(line):
            key = heading_key(line.text.rstrip(":："))
            left = _REFEREES_AT_MOST if key in REFEREE_HEADINGS and not _ON_REQUEST.search(line.text) else 0
            continue
        if left and _ON_REQUEST.search(line.text):
            left = 0  # no referee here: what follows is not theirs
            continue
        if left:
            out.add(n)
            left -= 1
        elif _REFEREE_WORD.search(line.text):
            out.add(n)
    return out


EMAIL_LABEL_RE = re.compile(r"\b(?:e-?mail|mail)\b\s*(?:address)?\s*[:：]?\s*$", re.I)


def email_choices(lines: list[Line]) -> list[Choice]:
    """In order: the emails near the top; labelled ones ("Email: ...")
    further down (a contact block at the end); any other. Never a referee's."""
    referees = referee_lines(lines)
    out: list[Choice] = []
    for n, line in enumerate(lines):
        if n in referees:
            continue
        for k, m in enumerate(EMAIL_RE.finditer(line.text)):
            labelled = bool(EMAIL_LABEL_RE.search(line.text[: m.start()]))
            # Further down, a line's first email as the rules always took it; any after it last.
            tier = 0 if n < 40 else 3 if k else 1 if labelled else 2
            clues = {"labelled": float(labelled), "at": float(m.start() > 0)}
            out.append(Choice(m.group(0).lower(), m.group(0), n, tier, clues))
    return ordered(out)


def email(lines: list[Line]) -> tuple[str, str] | None:
    return first(email_choices(lines))


def linkedin(lines: list[Line]) -> tuple[str, str] | None:
    referees = referee_lines(lines)
    for n, line in enumerate(lines):
        if n in referees:
            continue
        if m := LINKEDIN_RE.search(line.text):
            quote = m.group(0).rstrip(".")
            url = quote if quote.lower().startswith("http") else "https://" + quote
            return url, quote
    return None


def _phone_ok(candidate: str, labelled: bool = False) -> bool:
    digits = re.sub(r"\D", "", candidate)
    if not 8 <= len(digits) <= 16:
        return False
    if YEAR_RANGE_RE.search(candidate):  # employment years such as 1999-2001
        return False
    # A bare 8-digit run is only a phone if it looks like a Singapore mobile,
    # or a Singapore landline (6123 4567) after a phone label (1.176.4);
    # otherwise it is a reference number or a packed date (20240115).
    starts = "689" if labelled else "89"
    return not (len(digits) == 8 and not candidate.strip().startswith("+") and digits[0] not in starts)


# An identity card or passport number (Malaysian IC numbers look like phones).
ID_LABEL_RE = re.compile(
    r"\b(?:nric|mykad|i\.?/?c\.?(?:\s*no)?|passport|identity\s*card|kad\s*pengenalan)\b", re.I
)
# The number after such a label, blanked so a phone on the same line is still read.
ID_NUMBER_RE = re.compile(ID_LABEL_RE.pattern + r"[^\d+|]{0,12}[A-Z]{0,2}\d[\d \t-]*\d", re.I)

_PLUS_ON_LOCAL = re.compile(r"\+\s?\(?0")


def _local(quote: str) -> str:
    """The number with a "+" put on a local one taken off: no country code
    starts with 0 ("H/P: (+016)4282034" is (016)4282034)."""
    if not _PLUS_ON_LOCAL.match(quote):
        return quote
    value = quote.replace("+", "", 1).strip()
    return "(" + value if ")" in value and "(" not in value else value


_LABEL_ONLY = re.compile(rf"^{PHONE_LABEL_RE.pattern}\s*[:：]?\s*$", re.IGNORECASE)


def phone_choices(lines: list[Line]) -> list[Choice]:
    """In order: labelled numbers near the top ("Mobile: ...", or "Mobile" on
    the line above, as sidebars put it); any number near the top; labelled
    numbers further down (a sidebar read after the main column); the
    international (+) numbers. Never a referee's (under References, or on a
    line naming one) nor an identity card's number."""
    out: list[Choice] = []
    referees = referee_lines(lines)
    for n, line in enumerate(lines):
        if n in referees:  # a referee's number
            continue
        # Never an identity card's or passport's number (the line's phone still is).
        text = mask(mask(mask(mask(line.text, ID_NUMBER_RE), EMAIL_RE), LINKEDIN_RE), URL_RE)
        label_above = n > 0 and bool(_LABEL_ONLY.match(lines[n - 1].text))
        for m in PHONE_RE.finditer(text):
            quote = line.text[m.start() : m.end()].strip(" .-(")
            labelled = bool(PHONE_LABEL_RE.search(text[: m.start()][-30:])) or (
                label_above and m.start() == 0
            )
            if not _phone_ok(quote, labelled):
                continue
            value = _local(quote)
            if n < 40:
                tier = 0 if labelled else 1
            elif labelled:
                tier = 2
            elif value.startswith("+"):
                tier = 3
            else:
                continue
            kinds = _PHONE_KIND.findall(text[: m.start()][-30:])
            kind = kinds[-1].lower() if kinds else ""  # the nearest label before it
            clues = {
                "labelled": float(labelled),
                "label_above": float(label_above and m.start() == 0),
                "mobile_label": float(kind in _MOBILE_WORDS),
                "other_label": float(bool(kind) and kind not in _MOBILE_WORDS),
                "later_on_line": float(m.start() > 0),
            }
            out.append(Choice(value, quote, n, tier, clues))
    return ordered(out)


# The kind of number a label names: a mobile, or a home, office or fax line.
_PHONE_KIND = re.compile(
    r"\b(?:mobile|hp|h/p|handphone|cell|whatsapp|home|office|off|fax|work|tel|telephone|house)\b", re.I
)
_MOBILE_WORDS = frozenset(["mobile", "hp", "h/p", "handphone", "cell", "whatsapp"])


def phone(lines: list[Line]) -> tuple[str, str] | None:
    return first(phone_choices(lines))


# Pieces of a contacts line: "a | b", "a • b", columns three spaces apart, tabs.
_CONTACTS_SPLIT = re.compile(r"\s[|•·]\s|\s{3,}|\t")


DEMONYMS = {
    "malaysian": "MY",
    "malaysia": "MY",
    "singaporean": "SG",
    "singapore": "SG",
    "indonesian": "ID",
    "indonesia": "ID",
    "filipino": "PH",
    "philippine": "PH",
    "philippines": "PH",
    "thai": "TH",
    "vietnamese": "VN",
    "indian": "IN",
    "india": "IN",
    "chinese": "CN",
    "china": "CN",
    "bangladeshi": "BD",
    "pakistani": "PK",
    "sri lankan": "LK",
    "myanmar": "MM",
    "burmese": "MM",
    "bruneian": "BN",
    "australian": "AU",
    "british": "GB",
    "american": "US",
    "japanese": "JP",
    "korean": "KR",
    "south korean": "KR",
    "nepali": "NP",
    "nepalese": "NP",
    "taiwanese": "TW",
    "hongkonger": "HK",
}
# "Nationality: Malaysian", and a table's "Nationality | Malaysian" or "Nationality | : | Malaysian".
NATIONALITY_RE = re.compile(rf"\b{NATIONALITY}\s*(?:[:：|]\s*)*([A-Za-z][A-Za-z ]{{2,30}})", re.I)
# The same field, for every nationality (countries.py), and all that is in it. Without a colon its label
# starts the line and a nationality is all it has: not "Citizenship Georgia programme", nor a sentence.
_NATIONALITY_FIELD = re.compile(
    rf"(?:\b{NATIONALITY}\s*(?P<colon>[:：|])(?:\s*[:：|])*|^{NATIONALITY}\b|(?<=\s{{3}}){NATIONALITY}(?=\s\s))"
    r"\s*([^\W\d_][^|•·,;/\t]{1,40}?)(?=[|•·,;/\t]|\s{3}|$)",
    re.I,
)
# Singapore's name and then a residence there, and nothing more in the field
# ("Singapore PR", "Singapore (PR)", "Singapore [P.R.]", "Singapore Permanent
# Resident holder"): someone who lives there, not its citizen. Not a people's
# name ("Malaysian PR": hers), a pass, permit or visa (held by another
# country's national: "India S Pass"), a status set apart by a comma or a
# slash ("Malaysia, PR Singapore"), nor one followed by more ("Singapore PR
# (Malaysian)"). Only Singapore's: another country's ("Philippines (PR)",
# "Malaysia PR") most likely names her citizenship, as before.
_SP = r"[^\S\t\r\n]"  # one space, never a tab
_RESIDENT_THERE = re.compile(
    rf"(?:{_SP}|{_SP}?[(\[]{_SP}?)(?:PR|P\.R\.?|(?i:permanent{_SP}+residen(?:t|ce|cy)))"
    rf"(?:{_SP}+(?i:holder))?{_SP}?[)\]]?(?=$|{_CONTACTS_SPLIT.pattern})"
)


def _nationality_on(text: str) -> tuple[str, re.Match[str]] | None:
    """The first nationality of the candidate's a line states in a field of
    its own, not a relative's ("Spouse Nationality: Egyptian")."""
    for m in NATIONALITY_RE.finditer(text):
        word = m.group(1).strip().lower()
        demonym = next((d for d in sorted(DEMONYMS, key=len, reverse=True) if word.startswith(d)), None)
        if demonym and not of_a_relative(text, m.start()):
            there = demonym == "singapore" and _RESIDENT_THERE.match(text, m.start(1) + len(demonym))
            return None if there else (DEMONYMS[demonym], m)  # there: a permanent resident of Singapore
    for m in _NATIONALITY_FIELD.finditer(text):
        code = nationality_named(m.group(2), whole=not m.group("colon"))
        if code and not of_a_relative(text, m.start()):
            return code, m
    return None


def nationality_choices(lines: list[Line]) -> list[Choice]:
    """Each stated nationality ("Nationality: Malaysian", or under its label),
    not a relative's, nor a country its holder only lives in ("Citizenship:
    Singapore PR"): only what the CV states, never one guessed from a name or
    anything else."""
    out: list[Choice] = []
    family = family_lines(lines)

    def state(code: str, said: str, n: int, at: int) -> None:
        clues = {"citizenship": float(said.lower().startswith("citizen")), "at": float(at > 0)}
        out.append(Choice(code, said, n, 0, clues))

    under = {u.line: u for u in values_under(lines) if u.nationality}
    for n, line in enumerate(lines):
        if n in family:
            continue
        if found := _nationality_on(line.text):
            state(found[0], found[1].group(0).strip(" \t|•·,;/"), n, found[1].start())
        elif u := under.get(n):
            said = line.text[u.start : u.end].strip()
            if code := nationality_named(said, whole=len(said.split()) > 3 and "(" not in said):
                state(code, f"{lines[u.label].text} {said}" if u.joined else said, n, u.start)
    return out


def nationality(lines: list[Line]) -> tuple[str, str] | None:
    """A stated nationality, the first one (nationality_choices)."""
    return first(nationality_choices(lines))


NOTICE_RE = re.compile(
    r"\b(?:notice(?:\s+period)?|availability|available)\b\s*[:：]?\s*(?:of\s+)?"
    r"(?:(?P<n>\d{1,3}|one|two|three|four|six|1/2)\s*(?P<unit>days?|weeks?|months?)|(?P<now>immediate(?:ly)?))",
    re.IGNORECASE,
)
_WORD_NUMBERS = {"one": 1, "two": 2, "three": 3, "four": 4, "six": 6}


def notice_period(lines: list[Line]) -> tuple[str, str] | None:
    for line in lines:
        m = NOTICE_RE.search(line.text)
        if not m:
            continue
        quote = m.group(0).strip()
        if m.group("now"):
            return "0 day", quote
        raw = m.group("n").lower()
        if raw == "1/2":
            continue
        n = int(raw) if raw.isdigit() else _WORD_NUMBERS[raw]
        unit = m.group("unit").lower().rstrip("s")
        return f"{n} {unit}", quote
    return None
