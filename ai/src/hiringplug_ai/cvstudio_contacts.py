"""A formatted CV never shows how to reach the candidate: no phone number, no
email address, no LinkedIn or messenger name. A client who has one can go
round the agency.

CV Studio's prompt tells the AI to leave them out, and it does. But CV
Studio's rules then put back jobs the AI missed, from lines of the CV reading
"dates | company | role", and took a contact line for one: the dash in
"+60 12-345 6789 | dana.lim@example.com | Malaysia | LinkedIn: ..." read as a
range of dates (1.254.5). So here, around CV Studio's copied files, which stay
as they are:

- a line is put back as a job only when it is one (``is_job``);
- the finished CV is swept (``swept``): a job that is really a contact line
  goes, and a contact detail anywhere else is taken out of its text;
- the Word file itself is read again before it is sent (``left_in``).

What is a contact detail and what only looks like one (dates, amounts,
certificate numbers) is ``contact_details``'s to say. The candidate's own
email, phone, link and address stay in the CV's data (candidate.*), which the
template does not print and HyPlug needs.
"""

from __future__ import annotations

import copy
import re
from collections.abc import Callable, Sequence
from typing import Any

from .contact_details import LABEL, Known, Span, is_coded
from .contact_doubt import Doubt, neighbours, numbers_left, of_reach, to_call
from .cvstudio_box import box_from_jobs
from .cvstudio_phone import KEPT, printed
from .parsing.contacts import DEMONYMS
from .phone_numbers import digits_of, folded, is_dates, may_be_dates, number_of, without_length

_YEAR = re.compile(r"(?<!\d)(?:19|20)\d{2}(?!\d)")
_RANGE = re.compile(
    r"(?:19|20)\d{2}.*\D(?:19|20)\d{2}|\b(?:to|till|until|present|current|now|date|kini|sekarang)\b", re.I
)
_PARTICULARS = re.compile(
    r"^\W*(?:d\.?o\.?b|date of birth|birth|born|age|n?ric|ic|i/c|my\s?kad|passport|gender|sex|race|religion|"
    r"nationality|marital|fax|e-?mail|address)\b",
    re.I,
)
# "12 to 3A, Jalan Ampang", "+60 12 to 345": numbers with a dash that are no dates, nor "2-3 years".
_NO_DATES = re.compile(
    r"^(?!.*(?:19|20)\d{2})(?!.*\b(?:year|yr|month|mth|week|day|sem|tahun|bulan|hari))"
    r"(?!\W*\d{1,2}\s*-\s*\W?\d{1,2}\W*$)(?=.*\d\s*-\s*\d)",
    re.I | re.S,
)
_PERSONAL = frozenset(
    ["male", "female", "single", "married", "divorced", "widowed", "chinese", "malay", *DEMONYMS]
)
_NOBODY = Known()


def _dashed(dates: str) -> str:
    """CV Studio writes every dash between numbers as "to": as it was."""
    return re.sub(r"(?<=\d)\s*\bto\b\s*(?=[\d(])", "-", dates)


def is_job(row: dict[str, Any]) -> bool:
    """Whether a line CV Studio reads as "dates | company | role" is one, not
    the candidate's contact details or particulars ("+60 12-345 6789 | email
    | Malaysia", "DOB 12-03-1990 | Single | Malaysian")."""
    dates, company, title = (str(row.get(k) or "").strip() for k in ("date_range", "company", "title"))
    if _PARTICULARS.search(dates) or not _holds_dates(dates):
        return False
    if company and not out_of(company, _NOBODY):  # it names nothing but a way to reach someone
        return False
    # "12-03-1990 | Single | Malaysian": a birthday. A job in Malaysia has its years.
    ends = re.split(r"\s+(?:-|to)\s+", dates)
    return bool(_RANGE.search(dates) or (len(ends) > 1 and all(map(is_dates, ends)))) or not any(
        cell.lower().strip(" .") in _PERSONAL for cell in (company, title)
    )


def _holds_dates(dates: str) -> bool:
    said = without_length(_dashed(dates))
    return may_be_dates(said) or (number_of(said) is None and bool(_YEAR.search(out_of(said, _NOBODY))))


def only_jobs(rows_of: Callable[..., list[dict[str, Any]]]) -> Callable[..., list[dict[str, Any]]]:
    """CV Studio's reader of job lines, giving only the lines that are jobs,
    each without a superior's number written beside it."""

    def reader(*args: Any, **kwargs: Any) -> list[dict[str, Any]]:
        rows = [row for row in rows_of(*args, **kwargs) if is_job(row)]
        for row in rows:
            for key in ("company", "title"):
                if row.get(key):
                    row[key] = _without_superior(str(row[key]))
        return rows

    return reader


# In a company's or a role's cell a number that could be a phone's is one
# ("Tan Mei Ling 9876 5432"), but for a registration in brackets.
_IN_CELL = re.compile(
    r"(?<![\w(])\+?(?:\((?=\d{1,4}\)))?\d(?:[ .\-()]{0,2}\d){7,13}(?!\w)|(?<=\()0\d{8,10}(?=\))"
)


def _without_superior(cell: str) -> str:
    """ "Senior Engineer | En. Ahmad 019-876 5432", as a table's columns
    "Position | Superior & Contact No." are read: "Senior Engineer"."""
    parts = re.split(r"\s+\|\s+", cell)
    left = [
        p for p in parts if out_of(p, _NOBODY) == p and not any(_phone_in(m) for m in _IN_CELL.finditer(p))
    ]
    if left:
        return cell if len(left) == len(parts) else " | ".join(left)
    bare = _IN_CELL.sub(lambda m: "" if _phone_in(m) else m.group(0), out_of(cell, _NOBODY))
    return bare.strip(" -,/")


def _phone_in(m: re.Match[str]) -> bool:
    """A number in a cell that is a phone's, not a "Project 81234567"."""
    before = m.string[: m.start()]
    return number_of(m.group(0)) is not None and not is_coded(before, bare=m.group(0).isdigit())


# What is left round a detail taken out (GONE marks where): its label, then
# the marks between fields with nothing between them any more.
GONE = "\x00"
_NAMES = (
    r"(?:e-?mail(?:\s*(?:address|id))?|linked\s?in(?:\s*(?:profile|url))?|facebook|instagram|telegram|twitter|line|"
    r"we\s?chat|skype|viber|zalo)"
)
_DANGLING = re.compile(
    rf"(?<!\w)(?:(?:{LABEL}|{_NAMES}|contact(?:\s*details)?)\b\.?\s*(?:no\b\.?|num(?:ber)?\b|id\b)?\s*[:：\-–]?"
    rf"|(?:电话|電話|手机|手機|微信)\s*[:：]?|[a-z]\s?[:：])\s*{GONE}",
    re.I,
)
_BRACKETS = re.compile(rf"[(\[]\s*{GONE}[\s,;/|{GONE}]*[)\]]")
_BETWEEN = re.compile(rf"(?P<before>\s*[|·•,;/]\s*)?{GONE}(?:[\s|·•,;/]*{GONE})*(?P<after>\s*[|·•,;/]\s*)?")
# A sentence that only said how to reach the candidate says nothing once that is gone.
_REACH_WORDS = re.compile(
    r"(?:a|address|and|at|below|by|call|can|cell|chat|connect|contact(?:ed)?|details|do|drop|e|e-?mail|feel|for|"
    r"free|get|h|hesitate|home|hp|i|id|in|info(?:rmation)?|is|line|linkedin|m|mail|me|message|mobile|my|no|not|"
    r"number|on|or|phone|please|profile|reach(?:able|ed)?|send|skype|t|tel|telegram|text|the|this|through|to|"
    r"touch|url|via|wechat|whatsapp|with|you)"
)


def out_of(text: str, known: Known, stays: Sequence[Span] = (), more: Sequence[Span] = ()) -> str:
    """The text without contact details (and ``more``), but those that stay,
    tidied; "" when it said nothing else. One that shows none is given back as it is."""
    spans = sorted([*(span for span in known.spans(text) if span not in stays), *more])
    if not spans:
        return text
    out, last = "", 0
    for start, end, _ in spans:
        out += text[last:start] + GONE
        last = end
    out = _BRACKETS.sub(GONE, _DANGLING.sub(GONE, out + text[last:]))
    # "a | GONE | b" is "a | b"; at an end the mark goes too (strip below).
    out = _BETWEEN.sub(lambda m: m.group("before") or m.group("after") or " ", out)
    out = re.sub(r"\s+([,.;:)])", r"\1", re.sub(r"[ \t]{2,}", " ", out)).strip(" \t|·•,;/–—-")
    words = re.findall(r"[^\W\d_][^\W\d_\-]*", out.lower())
    return "" if all(_REACH_WORDS.fullmatch(w) for w in words) and not re.search(r"\d", out) else out


_MARKER = re.compile(r"\[(?:Phone|Email|Link) Redacted\]", re.I)  # in a blind CV


def _walk(
    value: Any, known: Known, doubt: Doubt | None = None, beside: Sequence[str] = (), *, named: bool = False
) -> Any:
    """What the template prints, without contact details. With a ``doubt`` (a CV
    made earlier) a number that may be none stays; beside: the texts next to it."""
    if isinstance(value, str):
        if doubt is None or not known.spans(value):
            return out_of(value, known)
        near = doubt.shows_sure(list(beside), known)
        stays = doubt.spans(value, known, beside=near, named=named)
        return out_of(value, known, stays, doubt.beside(value, known))
    if isinstance(value, list):
        out = [
            (item, _walk(item, known, doubt, neighbours(value, i), named=named))
            for i, item in enumerate(value)
        ]
        return [new for old, new in out if new not in ("", {}) or old in ("", {})]
    if isinstance(value, dict):
        name = str(value.get("category") or "").strip()  # "Licences", and what they are
        doubt, group = None if of_reach(name) else doubt, named or bool(name)
        return {
            k: v if str(k).startswith("_") else _walk(v, known, doubt, neighbours(value, k), named=group)
            for k, v in value.items()
        }
    return value


def _is_contact_line(
    entry: dict[str, Any], known: Known, school: bool = False, elsewhere: frozenset[str] = frozenset()
) -> bool:
    """A job (or a school) that is really a line of contact details: its dates
    are a phone number, or its name is only a way to reach someone. One with
    bullets is so only when each of them stands under another job too: a page's
    header read as a job took the bullets under it as well."""
    bullets = _bullets_of(entry)
    if bullets and not elsewhere.issuperset(bullets):
        return False
    dates = _dates_of(entry)
    bare = without_length(dates)
    if _PARTICULARS.search(dates) or (
        bool(str(entry.get("date_range") or "").strip())
        and not is_dates(bare)
        and (
            not dates
            or not out_of(dates, known)
            or (
                not may_be_dates(dates)
                and (
                    number_of(bare)
                    or (not school and (_NO_DATES.search(dates) or _over_cells(dates, entry, known)))
                )
            )
        )
    ):
        return True
    return _only_reach(_name_of(entry), known)


def _dates_of(entry: dict[str, Any]) -> str:
    return _MARKER.sub("", _dashed(str(entry.get("date_range") or ""))).strip()


def _name_of(entry: dict[str, Any]) -> str:
    return str(entry.get("company") or entry.get("institution") or "").strip()


def _only_reach(cell: str, known: Known) -> bool:
    """Whether a cell says only how to reach someone, blanked in a blind CV or not."""
    return bool(cell) and not out_of(_MARKER.sub("", cell).strip(), known)


# A street's words, or a unit's number, where dates should be.
_ADDRESS = re.compile(
    r"#\s?\d|\b(?:jalan|jln|lorong|lrg|persiaran|lebuh|taman|kampung|blk|blok|condo\w*|street|road|avenue|ave|"
    r"drive|lane|crescent)\b",
    re.I,
)
# As only a phone number is written: "+60 12", "0987 654 321". Any other number with a 0 in front may be
# short dates, however they are set apart: "0215 / 0821", "070897 > 250599".
_PHONES_ONLY = re.compile(r"\W*\+|\W*0(?=.*(?<!\d)\d{3}(?!\d))\d{1,3}(?:\D{1,4}\d{3,4}){2}\W*$", re.S)


def _in_doubt(entry: dict[str, Any], known: Known) -> bool:
    """Whether a line taken for contact details shows none for certain: only
    its dates are odd ("Part 1-2", "9101 to 1204"), and it may be a real job
    or school. It stays, and in a CV already made a person is told (``shown_by``)."""
    dates = _dates_of(entry)
    number = number_of(without_length(dates))
    if (
        _PARTICULARS.search(dates)
        or _ADDRESS.search(dates)
        or known.spans(dates)
        or (number and _PHONES_ONLY.match(dates))
        or _over_cells(dates, entry, known)
    ):
        return False
    titles = [str(role.get("title") or "") for role in entry.get("roles") or [] if isinstance(role, dict)]
    return not any(
        _MARKER.search(cell)
        or _only_reach(cell.strip(), known)
        or any(kind != "phone" for *_, kind in known.spans(cell))  # a superior's number stands by a real job
        for cell in (str(entry.get("date_range") or ""), _name_of(entry), *titles)
    )


def _bullets_of(entry: dict[str, Any]) -> list[str]:
    roles = [role for role in entry.get("roles") or [] if isinstance(role, dict)]
    return [str(bullet) for role in roles for bullet in role.get("bullets") or []]


def _bullets_elsewhere(entry: dict[str, Any], entries: list[Any]) -> frozenset[str]:
    if not _bullets_of(entry):
        return frozenset()
    return frozenset(b for e in entries if e is not entry and isinstance(e, dict) for b in _bullets_of(e))


def _over_cells(dates: str, entry: dict[str, Any], known: Known) -> bool:
    """A number cut over the dates and the company: "6789" and "+60 12-345"."""
    company = str(entry.get("company") or "")
    return bool(re.fullmatch(r"[\d\W]*\d[\d\W]*", dates) and not _YEAR.search(dates)) and bool(
        known.spans(f"{company} {dates}") or known.spans(f"{dates} {company}")
    )


def known_of(cv: dict[str, Any], source: str = "", identity: dict[str, Any] | None = None) -> Known:
    """What is known to be the candidate's: from the CV's data, from the CV
    they sent, and, for a blind CV, from who HyPlug knows them to be."""
    candidate = cv.get("candidate")
    return Known.of(candidate if isinstance(candidate, dict) else {}, identity or {}, source=source)


def swept(
    cv: dict[str, Any], source: str = "", identity: dict[str, Any] | None = None, *, earlier: bool = False
) -> dict[str, Any]:
    """A copy of the CV without the candidate's contact details in anything
    the Word template prints. Sweeping it again changes nothing: what is left
    beside a detail taken out may read as one too, so it is until it does.
    earlier: a CV made earlier that HyPlug cleans by itself, in which a number
    that may be a registration's stays (contact_doubt)."""
    known = known_of(cv, source, identity)
    doubt = Doubt(Known.of(identity or {})) if earlier else None
    out = _sweep(cv, known, cv, doubt)
    for _ in range(_SWEEPS):
        again = _sweep(out, known, cv, doubt)
        if again == out:
            break
        out = again
    return out


_SWEEPS = 5  # more than any text needs (each takes something out): only so that it always ends


def _sweep(
    cv: dict[str, Any], known: Known, before: dict[str, Any], doubt: Doubt | None = None
) -> dict[str, Any]:
    out = copy.deepcopy(cv)
    gone: set[str] = set()
    for key in ("work_experiences", "education"):
        entries = out.get(key)
        if not isinstance(entries, list):
            continue
        kept: list[Any] = []
        for entry in entries:
            if (
                isinstance(entry, dict)
                and _is_contact_line(entry, known, key == "education", _bullets_elsewhere(entry, entries))
                and not _in_doubt(entry, known)
            ):
                gone.add(str(entry.get("company") or "").strip())
                gone |= {
                    str(r.get("title") or "").strip() for r in entry.get("roles") or [] if isinstance(r, dict)
                }
            else:
                kept.append(entry)
        out[key] = kept
    for key, value in out.items():
        if key == "candidate" and isinstance(value, dict):
            if is_dates(
                str(value.get("phone") or "")
            ):  # CV Studio takes a CV's first long number, a job's years too
                value["phone"] = ""
            for name, given in value.items():
                if name not in KEPT and isinstance(given, str | list):
                    box = {k: v for k, v in value.items() if k not in KEPT}
                    left = _walk(given, known, doubt, neighbours(box, name))
                    value[name] = "" if given in gone and given else left
        elif not str(key).startswith("_"):
            out[key] = _walk(value, known, doubt, named=key == "certifications")
    taken_out = len(out.get("work_experiences") or []) < len(cv.get("work_experiences") or [])
    box_from_jobs(out, before, line_taken_out=taken_out)
    return out


def left_in(
    text: str,
    cv: dict[str, Any],
    source: str = "",
    identity: dict[str, Any] | None = None,
    *,
    earlier: bool = False,
) -> list[str]:
    """What a finished Word file's text still shows of how to reach the
    candidate, line by line: two lines read as one could look like a number.
    Not the numbers left in doubt in a CV made earlier (``swept``)."""
    known = known_of(cv, source, identity)
    stay = frozenset[str]()
    if earlier:
        stay = numbers_left(printed(swept(cv, source, identity, earlier=True)), known)
    return list(
        dict.fromkeys(
            kind
            for line in text.splitlines()
            for a, b, kind in known.spans(line)
            if not (kind == "phone" and digits_of(folded(line[a:b])[0]) in stay)
        )
    )


# ---------------------------------------------------------------- the formatted CVs already made
_LINKEDIN = re.compile(r"linkedin|lnkd", re.I)
_KINDS = ("phone", "email", "linkedin", "messaging", "personal")


def _kind(kind: str, said: str) -> str:
    """What was found, as HyPlug names it (CvContactKind)."""
    if kind in ("phone", "email"):
        return kind
    # LinkedIn's own, or the profile's name alone ("dana-lim-4b7a21"), not "wa.me/60123456789".
    theirs = _LINKEDIN.search(said) or (kind == "profile link" and not re.search(r"\.\w+/", said))
    return "linkedin" if theirs else "messaging"


# As many digits in a row as a phone number has: "03-8090 7060 ext 1234", "Tel: 03-1234 5678 (H) 012-".
_LONG_NUMBER = re.compile(r"(?<!\w)[+(]*\d(?:[ .\-()/]{0,3}\d){6,}")


def shown_by(cv: dict[str, Any], identity: dict[str, Any] | None = None) -> list[str]:
    """What a CV made earlier shows that ``swept`` takes out of it, by kind.
    A job that is really a line of contact details is one, blanked or not: a
    blind CV with "[Email Redacted]" for its last company is laid out again
    too. One in doubt is told as well, and as it stays, it is a person's to do;
    so is a number that only may be one to call ("WhatsApp me on 9553 9081")."""
    known = known_of(cv, "", identity)
    found = {_kind(kind, text[a:b]) for text in printed(cv) for a, b, kind in known.spans(text)}
    jobs = [job for job in cv.get("work_experiences") or [] if isinstance(job, dict)]
    roles = [role for job in jobs for role in job.get("roles") or [] if isinstance(role, dict)]
    cells = [str(job.get("company") or "") for job in jobs] + [str(role.get("title") or "") for role in roles]
    doubt = Doubt(Known.of(identity or {}))
    if any(to_call(t, known) or doubt.beside(t, known) for t in printed(cv)) or any(
        to_call(t, known, cell=True) for t in cells
    ):
        found.add("phone")
    for key in ("work_experiences", "education"):
        entries = [e for e in cv.get(key) or [] if isinstance(e, dict)]
        for entry in entries:
            if _is_contact_line(entry, known, key == "education", _bullets_elsewhere(entry, entries)):
                dates = _dates_of(entry)
                if (
                    number_of(without_length(dates))
                    or _over_cells(dates, entry, known)
                    or (_LONG_NUMBER.search(dates) and not _PARTICULARS.search(dates))
                ):
                    found.add("phone")
                elif not any(known.spans(text) for text in printed(entry)):
                    found.add("personal")
    return [kind for kind in _KINDS if kind in found]


def shown_in(text: str, identity: dict[str, Any]) -> list[str]:
    """What a formatted CV's own text shows of how to reach the candidate, by
    kind, when what it says is not kept. The agency's template may have the
    agency's number: a number is one of theirs when it is known to be, or was
    written as CV Studio wrote a number for dates ("+60 12 to 345 6789")."""
    known = Known.of(identity)
    found = set()
    for line in text.splitlines():
        for a, b, kind in known.spans(line):
            if kind != "phone" or known.has(line[a:b]) or re.search(r"\d\s+to\s+\d", line[a:b]):
                found.add(_kind(kind, line[a:b]))
    return [kind for kind in _KINDS if kind in found]
