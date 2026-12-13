"""Contact details and personal facts: email, phone, LinkedIn, name, location,
nationality and notice period.

Rules come from Kano's CV scanner, where each was added after a real CV broke
the simpler version (noted next to the rule).
"""

from __future__ import annotations

import re

from .choice import Choice, first, ordered
from .dates import RANGE_RE
from .job_groups import role_title
from .layout import Line, heading_key
from .vocab import WANTS, is_town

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


def _starts_section(line: Line) -> bool:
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
        if _starts_section(line):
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


LOCATION_LABEL_RE = re.compile(
    r"^(?:address|location|current\s+location|based\s+in|alamat)\s*[:：]\s*(.+)$", re.I
)
_COUNTRY_TAIL = re.compile(
    r"\b(?:malaysia|singapore|indonesia|philippines|thailand|vietnam|india|brunei|hong kong|australia)\b",
    re.I,
)


def location_choices(lines: list[Line]) -> list[Choice]:
    """In order: labelled addresses ("Address: ..."); a place among the
    header's contacts; places after a title in the header."""
    out: list[Choice] = []
    for n, line in enumerate(lines[:60]):
        if m := LOCATION_LABEL_RE.match(line.text):
            quote = m.group(1).strip()
            out.append(Choice(_short_place(quote), quote, n, 0, _place_clues(quote, labelled=True)))
    titled: list[Choice] = []
    for n, line in enumerate(lines[:8]):
        # "Pune, Maharashtra, India | 98604 70944 | vinod@...": the place among the contacts.
        for text in (p.strip() for p in _CONTACTS_SPLIT.split(line.text)):
            if len(text) <= 80 and _COUNTRY_TAIL.search(text) and not EMAIL_RE.search(text) and "," in text:
                if _headline(text):
                    if places := _places_after_title(text, line):
                        clues = _place_clues(places, titled=True)
                        titled.append(Choice(_short_place(places), places, n, 2, clues))
                    continue
                out.append(Choice(_short_place(text), text, n, 1, _place_clues(text)))
    # "Data Analyst, Kuala Lumpur, Malaysia": only when the header gives no
    # address, even one HyPlug cannot place ("No 12, Jalan Contoh, Petaling Jaya").
    if titled and not any(_an_address(p.strip()) for x in lines[:12] for p in _CONTACTS_SPLIT.split(x.text)):
        out.extend(titled)
    return ordered(out)


def _place_clues(text: str, labelled: bool = False, titled: bool = False) -> dict[str, float]:
    return {
        "labelled": float(labelled),
        "titled": float(titled),
        "postcode": float(bool(re.search(r"\b\d{4,6}\b", text))),
        "country": float(bool(_COUNTRY_TAIL.search(text))),
        "parts": min(text.count(",") + 1, 6) / 6,
    }


def location(lines: list[Line]) -> tuple[str, str] | None:
    return first(location_choices(lines))


_CONTACTS_SPLIT = re.compile(r"\s[|•·]\s|\s{3,}|\t")


def _an_address(text: str) -> bool:
    """A piece with a comma and an address's number ("No 12, Jalan Contoh,
    47810 Petaling Jaya"), or one naming a country that no title leads."""
    if "," not in text or EMAIL_RE.search(text):
        return False
    return bool(re.search(r"\d", text)) or (bool(_COUNTRY_TAIL.search(text)) and not _headline(text))


def _places_after_title(text: str, line: Line) -> str | None:
    """The places after a title ("Data Analyst, Kuala Lumpur, Malaysia",
    "Nurse, Pune, Maharashtra, India"): a town or state and then its country,
    every part one HyPlug knows. Not a title with a country alone ("Head of
    Sales, Singapore": often the market covered), nor an employer ("Engineer,
    Grab, Singapore", "Engineer at Grab, Singapore"), a field, a wish or a
    second country, nor a job's line (in the work history, or dated), nor a
    wish or a label before the title ("Seeking: Data Analyst, Kuala Lumpur,
    Malaysia", "Aspiring Data Analyst, ...", "Objective: ..."): the job she
    would like or applies for, and where."""
    if re.search(r"\s(?:at|@)\s", text) or line.section == "experience" or RANGE_RE.search(line.text):
        return None
    title, *towns, country = (p.strip() for p in text.split(","))
    # "Aspiring" here only: where she lives still reads the line's places, as before (residence.py).
    if ":" in title or WANTS.search(text) or re.search(r"(?i)\baspiring\b", text):
        return None
    if not towns or not (_COUNTRY_TAIL.search(country) and is_town(country)):
        return None
    if any(_COUNTRY_TAIL.search(p) or not is_town(p) for p in towns):
        return None
    return text.split(",", 1)[1].strip()


def _headline(text: str) -> bool:
    """A title and employer ("Regional Manager, Grab Singapore", "Engineer at
    Grab, Singapore"), not an address: it starts with a title, and has none of
    an address's numbers. A title's word inside a place's name ("Damansara
    Commercial Centre, Petaling Jaya", "Head Street, George Town") is no title."""
    return role_title(re.split(r",|\s(?:at|@)\s", text)[0]) and not re.search(r"\d", text)


def _short_place(address: str) -> str:
    """The last two parts of an address, without postcodes: "..., 47301 Petaling Jaya, Selangor"."""
    parts = [re.sub(r"\b\d{4,6}\b", "", p).strip(" .") for p in address.split(",")]
    parts = [p for p in parts if p]
    return ", ".join(parts[-2:])[:120] if parts else address[:120]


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
NATIONALITY_RE = re.compile(
    r"\b(?:nationality|citizenship|warganegara(?:an)?)\s*[:：]?\s*([A-Za-z][A-Za-z ]{2,30})", re.I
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


def nationality_choices(lines: list[Line]) -> list[Choice]:
    """Each stated nationality ("Nationality: Malaysian"), not a country its
    holder only lives in ("Citizenship: Singapore PR"): only what the CV
    states, never one guessed from a name or anything else."""
    out: list[Choice] = []
    for n, line in enumerate(lines):
        if m := NATIONALITY_RE.search(line.text):
            word = m.group(1).strip().lower()
            for demonym, code in sorted(DEMONYMS.items(), key=lambda kv: -len(kv[0])):
                if word.startswith(demonym):
                    after = m.start(1) + len(demonym)
                    if demonym == "singapore" and _RESIDENT_THERE.match(line.text, after):
                        break  # a permanent resident there
                    label = m.group(0).split()[0].lower().rstrip(":：")
                    clues = {"citizenship": float(label.startswith("citizen")), "at": float(m.start() > 0)}
                    out.append(Choice(code, line.text[m.start() : m.end()].strip(), n, 0, clues))
                    break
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
