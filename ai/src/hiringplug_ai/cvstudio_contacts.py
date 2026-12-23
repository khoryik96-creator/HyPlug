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
from collections.abc import Callable
from typing import Any

from .contact_details import LABEL, Known, is_dates, number_of
from .parsing.contacts import DEMONYMS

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
    r"^(?!.*(?:19|20)\d{2})(?!.*\b(?:year|yr|month|mth|week|tahun|bulan))(?=.*\d\s*-\s*\d)", re.I | re.S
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
    return bool(_RANGE.search(dates)) or not any(
        cell.lower().strip(" .") in _PERSONAL for cell in (company, title)
    )


def _holds_dates(dates: str) -> bool:
    said = _dashed(dates)
    return number_of(said) is None and (is_dates(said) or bool(_YEAR.search(out_of(said, _NOBODY))))


def only_jobs(rows_of: Callable[..., list[dict[str, Any]]]) -> Callable[..., list[dict[str, Any]]]:
    """CV Studio's reader of job lines, giving only the lines that are jobs."""

    def reader(*args: Any, **kwargs: Any) -> list[dict[str, Any]]:
        return [row for row in rows_of(*args, **kwargs) if is_job(row)]

    return reader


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


def out_of(text: str, known: Known) -> str:
    """The text without contact details, tidied; "" when it said nothing else.
    A text that shows none is given back as it is."""
    spans = known.spans(text)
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


# The candidate's own details, kept in the data and printed nowhere.
_KEPT = frozenset(["name", "email", "phone", "linkedin", "address"])
_MARKER = re.compile(r"\[(?:Phone|Email|Link) Redacted\]", re.I)  # in a blind CV


def _walk(value: Any, known: Known) -> Any:
    if isinstance(value, str):
        return out_of(value, known)
    if isinstance(value, list):
        out = [(item, _walk(item, known)) for item in value]
        return [new for old, new in out if new not in ("", {}) or old in ("", {})]
    if isinstance(value, dict):
        return {k: v if str(k).startswith("_") else _walk(v, known) for k, v in value.items()}
    return value


def _is_contact_line(entry: dict[str, Any], known: Known) -> bool:
    """A job (or a school) that is really a line of contact details: its dates
    are a phone number, or its name is only a way to reach someone."""
    if any(role.get("bullets") for role in entry.get("roles") or [] if isinstance(role, dict)):
        return False
    dates = _MARKER.sub("", _dashed(str(entry.get("date_range") or ""))).strip()
    shown = bool(entry.get("date_range")) and not is_dates(dates)
    if _PARTICULARS.search(dates) or (
        shown and (not dates or number_of(dates) or not out_of(dates, known) or _NO_DATES.search(dates))
    ):
        return True
    name = str(entry.get("company") or entry.get("institution") or "").strip()
    return bool(name) and not out_of(_MARKER.sub("", name).strip(), known)


def known_of(cv: dict[str, Any], source: str = "", identity: dict[str, Any] | None = None) -> Known:
    """What is known to be the candidate's: from the CV's data, from the CV
    they sent, and, for a blind CV, from who HyPlug knows them to be."""
    candidate = cv.get("candidate")
    return Known.of(candidate if isinstance(candidate, dict) else {}, identity or {}, source=source)


def swept(cv: dict[str, Any], source: str = "", identity: dict[str, Any] | None = None) -> dict[str, Any]:
    """A copy of the CV without the candidate's contact details in anything
    the Word template prints. Sweeping it again changes nothing."""
    known = known_of(cv, source, identity)
    out = copy.deepcopy(cv)
    gone: set[str] = set()
    for key in ("work_experiences", "education"):
        entries = out.get(key)
        if not isinstance(entries, list):
            continue
        kept = []
        for entry in entries:
            if isinstance(entry, dict) and _is_contact_line(entry, known):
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
                if name not in _KEPT and isinstance(given, str | list):
                    # Empty, the renderer takes the first job's company and title.
                    value[name] = "" if given in gone and given else _walk(given, known)
        elif not str(key).startswith("_"):
            out[key] = _walk(value, known)
    return out


def left_in(
    text: str, cv: dict[str, Any], source: str = "", identity: dict[str, Any] | None = None
) -> list[str]:
    """What a finished Word file's text still shows of how to reach the
    candidate, line by line: two lines read as one could look like a number."""
    known = known_of(cv, source, identity)
    return list(dict.fromkeys(kind for line in text.splitlines() for _, _, kind in known.spans(line)))
