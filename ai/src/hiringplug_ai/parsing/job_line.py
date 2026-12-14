"""One line of work history: the title, the company and the names that could be
either ("Accountant | ABC Sdn Bhd", "Accountant at ABC Sdn Bhd", "Sales Engineer,
Contoh Sdn Bhd"). The work-history reader (experience.py) decides which lines
of a job to read; this reads each.
"""

from __future__ import annotations

import re

from .job_parts import department, kind, names_an_area, scope
from .layout import BULLET, is_bullet
from .vocab import (
    COMPANY_RE,
    LEGAL_SUFFIX_RE,
    ROLE_RE,
    TABLE_HEADER_RE,
    is_place,
    is_sentence,
    is_town,
    strip_duration,
)

OTHER_LABEL = re.compile(
    r"^(?:client|customer|project(?:\s+name)?|(?:duration|period|tenure)(?:\s+of\s+(?:employment|service))?|"
    r"employment\s+(?:period|duration|dates?)|location|team|reporting\s+to|industry|"
    r"responsibilit\w*|achievements?|key\s+\w+|scope|environment|technolog\w*|tools?)\s*[:：]",
    re.I,
)
NUMBERING = re.compile(r"^\(?\d{1,2}[.)]\s+")
_CLIENT = re.compile(
    r"\s*[-–(]?\s*\bclients?\s*[:：][^|]*", re.I
)  # "Coforge client :UOB | DBA" -> employer Coforge
STRONG_SPLIT = re.compile(r"\s*\|\s*|\s+[-–—]\s+|\s+·\s+|\s*•\s*|\s*\t\s*|\s{3,}")  # a tab too
_SEPARATED = re.compile(f"({STRONG_SPLIT.pattern})")
_DASHED = re.compile(r"\s[-–—]\s")
_DASHES = ("-", "–", "—")
_COMMA_SPLIT = re.compile(r",\s+(?=[A-Z0-9(])")
AT = re.compile(r"\s+(?:at|@)\s+")
_DUTY_START = re.compile(
    r"^(?:responsible|manag(?:e|ed|ing)|assist(?:ed|ing)?|handl(?:e|ed|ing)|prepar(?:e|ed|ing)|develop(?:ed|ing)?|"
    r"led|lead\s+(?:a|the)\b|coordinat(?:e|ed|ing)|ensur(?:e|ed|ing)|perform(?:ed|ing)?|maintain(?:ed|ing)?|"
    r"provid(?:e|ed|ing)|support(?:ed|ing)|implement(?:ed|ing)?|work(?:ed|ing)|key\s+(?:responsibilities|"
    r"achievements)|responsibilit(?:y|ies)|achievements?|duties|reporting\s+to)\b",
    re.IGNORECASE,
)


def trim(text: str) -> str:
    """Strip separators, a sentence's full stop ("consultant." but not "Inc."), and
    brackets only when unbalanced: "(Hons)" stays whole."""
    text = text.strip(" ,;:|-–—·")
    if re.search(r"[a-z]{5,}\.$", text):
        text = text[:-1]
    while text and text[-1] in ")]" and text.count("(") + text.count("[") < text.count(")") + text.count("]"):
        text = text[:-1].strip(" ,;:|-–—·")
    while text and text[0] in "([" and text.count("(") + text.count("[") > text.count(")") + text.count("]"):
        text = text[1:].strip(" ,;:|-–—·")
    return text


_URL = re.compile(r"(?:https?://|www\.)\S+|\S*linkedin\.com\S*|\S+@\S+\.\w+", re.IGNORECASE)


def clean(text: str) -> str:
    text = NUMBERING.sub("", BULLET.sub("", _URL.sub(" ", text)))
    text = re.sub(r"\(\s*\)", " ", strip_duration(text))
    return trim(re.sub(r"\s+", " ", text))


# A lowercase start with an ordinary joining word later: the rest of a sentence
# ("exceptional SLA with partners"), not a brand written in lowercase ("foodpanda Malaysia").
_CONTINUATION = re.compile(r"[a-z]{4,}\s.*\b(?:with|and|of|to|the|for|in|on|by|across|from|while)\b")


def headline(text: str) -> bool:
    """A short line that can hold a title or a company: not a bullet, a sentence or a duty."""
    words = text.split()
    return (
        bool(text)
        and not is_bullet(text)
        and len(words) <= 14
        and len(text) <= 140
        and not re.search(r"[a-z]{4,}\.$", text)  # ends like a sentence (but "Sdn. Bhd." is fine)
        # the rest of a sentence ("exceptional SLA with partners"), not a lowercase title ("head of finance")
        and not (_CONTINUATION.match(text) and not ROLE_RE.search(text))
        and not _DUTY_START.match(text)
        and not OTHER_LABEL.match(text)
        and not TABLE_HEADER_RE.match(text)  # a table's header row: "Organization Role Duration"
        and not is_sentence(text)
    )


def without_places(segment: str) -> str:
    """ "CIMB Bank, Kuala Lumpur" -> "CIMB Bank"."""
    parts = _COMMA_SPLIT.split(segment)
    kept = [p for p in parts if not is_place(clean(p))]
    return clean(", ".join(kept)) if kept else ""


Found = tuple[str | None, str | None, list[str]]


def from_text(text: str) -> Found:
    """Title, company, and names that could be either, from one line (or a
    line joined with its continuation)."""
    text = _CLIENT.sub(" ", text)
    if (m := list(AT.finditer(text))) and kind(clean(text[: m[-1].start()])) != "skip":
        head = clean(text[: m[-1].start()])
        employer = without_places(STRONG_SPLIT.split(text[m[-1].end() :])[0])  # "Acme · Bangalore" -> "Acme"
        return head or None, employer or None, []
    pieces = [p for p in _pieces(text) if not _town_line(p)]
    segments = [x for x in (without_places(seg) for seg in pieces) if len(x) >= 2]
    # A name with its place after a comma ("Mara Innovation Labs, India"): an employer.
    placed = {without_places(seg) for seg in pieces if "," in seg and without_places(seg) != clean(seg)}
    if len(segments) == 1 and (pair := _comma_pair(segments[0])):
        return pair[0], pair[1], []  # "Sales Engineer, Contoh Sdn Bhd", "Maybank, Finance Manager"
    if len(segments) == 1 and kind(segments[0]) == "":  # one segment, maybe "Title, Company"
        segments = [x for x in (clean(p) for p in _COMMA_SPLIT.split(segments[0])) if len(x) >= 2]
    if len(segments) > 1 and kind(segments[0]) == "title" and all(scope(seg) for seg in segments[1:]):
        # "Product Management Lead — Payment, Cards, Digital Product": what the role
        # covers, not an employer (that is on its own line).
        return clean(text), None, []
    title, company, unknown = _assign(segments)
    if company is None and (
        named := next((u for u in unknown if u in placed and not ROLE_RE.search(u)), None)
    ):
        company, unknown = named, [u for u in unknown if u != named]
    if company and title:
        title = _whole_title(text, title, company)
    elif not company and title and _DASHED.search(text):
        # "IT Engineer - Storage and Backup DevOps Engineer", "Senior Manager - Operations":
        # dashes inside one title (a department is no employer), its places no part of it.
        whole = _unplaced(text)
        if (
            kind(segments[0]) == "title"
            and all(kind(seg) == "title" or department(seg) for seg in segments[1:])
            and kind(whole) == "title"
            and headline(whole)
        ):
            title, unknown = whole, []
    return title, company, unknown


# Malaysia's states: a name before one, then the country, is a town ("Gebeng, Pahang, Malaysia").
_STATE = re.compile(
    r"(?i)(?:selangor|johor|kedah|kelantan|terengganu|pahang|perak|perlis|penang|pulau pinang|melaka|malacca|"
    r"negeri sembilan|sabah|sarawak|labuan)"
)


def _town_line(piece: str) -> bool:
    """Where a job was, its town not in PLACES: "Bayan Lepas, Penang, Malaysia" (a town, its state
    and country), "Tampines, Singapore"; never an employer with its place ("Mara Labs, India",
    "Sampel Pay, Kuala Lumpur, Malaysia")."""
    parts = [clean(p) for p in _COMMA_SPLIT.split(piece)]
    if len(parts) < 2 or not all(is_place(p) for p in parts[1:]) or is_place(parts[0]):
        return False
    return is_town(parts[0]) or (
        len(parts) >= 3 and kind(parts[0]) == "" and bool(_STATE.fullmatch(parts[1]))
    )


def _unplaced(text: str) -> str:
    """A dashed title without the places a "|", "·" or a column gap sets apart ("Executive - Finance |
    Kuala Lumpur"); a place after a dash is part of a title made of titles ("Country Manager -
    Malaysia"), never of one with a department ("Executive - Finance - Kuala Lumpur")."""
    parts = _SEPARATED.split(text)
    named = [k for k in range(0, len(parts), 2) if (p := clean(parts[k])) and not is_place(p)]
    if not named:
        return ""
    first, last = named[0], named[-1]
    if all(kind(clean(parts[k])) == "title" for k in named):
        while first > 0 and parts[first - 1].strip() in _DASHES:
            first -= 2
        while last + 2 < len(parts) and parts[last + 1].strip() in _DASHES:
            last += 2
        return clean("".join(parts[first : last + 1]))
    if any(sep.strip() not in _DASHES for sep in parts[first + 1 : last : 2]):
        return ""  # "Analyst - Data | Data": a name after the department
    kept = _COMMA_SPLIT.split("".join(parts[first : last + 1]))
    while len(kept) > 1 and not re.search(r"[()]", kept[-1]) and is_place(clean(kept[-1])):  # "Finance, KL"
        kept.pop()
    return clean(", ".join(kept))


def _pieces(text: str) -> list[str]:
    """text split at its separators, a department kept with the title before it across a
    dash: "Senior Manager - Operations | Grab" -> ["Senior Manager - Operations", "Grab"]."""
    parts = _SEPARATED.split(text)
    out = parts[:1]
    for sep, piece in zip(parts[1::2], parts[2::2], strict=True):
        seg = clean(piece)
        if (
            sep.strip() in _DASHES
            and department(seg)
            and kind(seg) != "company"
            and kind(clean(out[-1])) == "title"
        ):
            out[-1] += sep + piece
        else:
            out.append(piece)
    return out


def _assign(segments: list[str]) -> Found:
    title = company = None
    unknown: list[str] = []
    mixed: list[str] = []
    for seg in segments:
        k = kind(seg)
        if "," in seg and COMPANY_RE.search(seg) and ROLE_RE.search(seg):
            mixed.append(seg)
        # The employer: the first company, or a later one with a legal name ("Contoh Sdn Bhd").
        if k == "company" and (
            company is None or (LEGAL_SUFFIX_RE.search(seg) and not LEGAL_SUFFIX_RE.search(company))
        ):
            company = seg
        elif k == "title" and title is None:
            title = seg
        elif k == "":
            unknown.append(seg)
    for seg in mixed:  # "Integration Stream Lead, City Savings Bank", when nothing better was found
        parts = [clean(p) for p in _COMMA_SPLIT.split(seg)]
        kinds = [kind(p) for p in parts]
        if company is None and "title" in kinds and "company" in kinds:
            title, company = parts[kinds.index("title")], parts[kinds.index("company")]
    return title, company, unknown


# What follows a title after a comma without being its employer: a region, a
# team or a project, a level ("Head of Sales, Asia Pacific", "Engineer, Backend").
_NO_EMPLOYER = re.compile(
    r"\b(?:pacific|south\s*east|emea|americas?|europe|middle\s+east|africa|latam|regional|worldwide|"
    r"north|south|east|west|central|projects?|teams?|backend|back-end|frontend|front-end|full[\s-]?stack|"
    r"cloud|ui|ux|qa|sr|jr|i{1,3}|iv)\b",
    re.IGNORECASE,
)


def _employer(piece: str) -> int:
    """How surely piece is an employer's name after or before a title: 3 with a
    legal name ("Contoh Sdn Bhd"), 2 with a company word ("Contoh Bank"), 1 a
    capitalised name with neither ("Shopee", "Kedai Bunga Contoh"), 0 none (a
    department, "Human Resources", "Market Risk"; a region; a title)."""
    k = kind(piece)
    if k == "company":
        return 3 if LEGAL_SUFFIX_RE.search(piece) else 2
    if (
        k == ""
        and re.match(r"[A-Z0-9]", piece)
        and not names_an_area(piece)
        and not _NO_EMPLOYER.search(piece)
    ):
        return 1
    return 0


def _comma_pair(segment: str) -> tuple[str, str] | None:
    """A title and its employer written as one piece with a comma between them,
    either way round: "Sales Engineer, Kawalan Sampel Sdn Bhd", "Senior
    Recruiter, Shopee", "Sinar Contoh Berhad, Procurement Executive". Not a
    title with its department ("Executive, Human Resources") or region."""
    parts = [clean(p) for p in _COMMA_SPLIT.split(segment)]
    best: tuple[int, int, str, str] | None = None
    for k in range(1, len(parts)):
        left, right = ", ".join(parts[:k]), ", ".join(parts[k:])
        for title, company in ((left, right), (right, left)):
            sure = _employer(company)
            if sure and kind(title) == "title" and len(title) >= 2:
                score = (sure, -company.count(","))  # the surest employer, then the shortest
                if best is None or score > best[:2]:
                    best = (*score, title, company)
    return (best[2], best[3]) if best else None


def _whole_title(text: str, title: str, company: str) -> str:
    """The whole rest of the line is the title when it reads as one:
    "Dell Technologies - Senior Advisor - Database Administrator"."""
    rest = text.replace(company, " ", 1)
    for seg in STRONG_SPLIT.split(rest):
        if seg.strip() and is_place(clean(seg)):
            rest = rest.replace(seg, " ", 1)
    rest = clean(rest)
    whole = (
        title in rest
        and "|" not in rest
        and rest.count(",") <= title.count(",")
        and kind(rest) == "title"
        and headline(rest)
    )
    return rest if whole else title
