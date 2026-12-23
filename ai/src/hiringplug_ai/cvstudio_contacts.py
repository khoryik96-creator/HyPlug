"""A formatted CV never shows how to reach the candidate: no phone number, no
email address, no LinkedIn or messaging link. A client who has one can go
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

The candidate's own email, phone, link and address stay in the CV's data
(candidate.*), which the template does not print and HyPlug needs.
"""

from __future__ import annotations

import copy
import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from typing import Any

from .parsing.contacts import DEMONYMS, EMAIL_RE, ID_NUMBER_RE

# Profiles and messengers a person is reached on. A portfolio, a code
# repository or a company's website is work a client may look at.
LINK_RE = re.compile(
    r"(?<![\w.\-])(?:https?://)?(?:[a-z]{2,3}\.|www\.|m\.)?"
    r"(?:linkedin\.com|lnkd\.in|facebook\.com|fb\.com|instagram\.com|wa\.me|api\.whatsapp\.com|"
    r"t\.me|telegram\.me|line\.me|twitter\.com|x\.com|tiktok\.com)/[^\s|,;)\]]*",
    re.I,
)
# A company's or a school's LinkedIn page is not a way to the candidate.
_NOT_THEIRS = re.compile(r"linkedin\.com/(?:company|school|jobs|showcase|learning)\b", re.I)

_MONTH = r"(?:jan|feb|mac|mar|apr|may|mei|jun|jul|aug|ogos|sep|oct|okt|nov|dec|dis)[a-z]*"
_NUMBER_DATE = (
    r"(?<!\d)(?:"
    r"(?:19|20)\d{2}[./\-](?:0?[1-9]|1[0-2])(?:[./\-]\d{1,2})?"  # 2019-03, 2019/03/15
    r"|(?:19|20)\d{2}(?:0[1-9]|1[0-2])"  # 201903
    r"|(?:\d{1,2}[./\-]){0,2}(?:19|20)\d{2}"  # 2019, 03/2019, 15-03-2019
    r"|(?:0?[1-9]|1[0-2])[/.']\d{2}"  # 03/19
    r")(?!\d)"
)
_NUMBER_DATE_RE = re.compile(_NUMBER_DATE)
_ONLY_NUMBERS = re.compile(r"[+\d\s().,/~\-–—]+")
# "03-2012 5678": a Kuala Lumpur number whose first half reads as a month and a year.
_LANDLINE = re.compile(r"\s*\(?0\d{1,2}\)?[\s\-–—]*\d{4}\s*\d{4}\s*")
_TO = re.compile(r"\b(?:to|or|and)\b", re.I)  # CV Studio writes a range's dash as "to"

_LABEL = (
    r"(?:tel(?:ephone)?|mobile|hand\s?phone|h\s?/\s?p|hp|phone|cell(?:ular)?|whats\s?app|"
    r"contact\s*(?:no|num(?:ber)?)|no\.?\s*tel(?:efon)?)"
)
_LABELLED_PHONE = re.compile(
    rf"\b{_LABEL}\b\.?\s*(?:no\b\.?|num(?:ber)?\b)?\s*[:：.\-]?\s*(?P<n>\+?\(?\d[\d\s().\-–]{{6,}}\d)", re.I
)
_GAP = r"(?:[\s().\-–]|\bto\b)*"  # CV Studio may have written its dash as "to"
_PLUS_PHONE = re.compile(rf"(?<![\w+])\(?\+\s?\(?\d{{1,3}}\)?{_GAP}\d(?:{_GAP}\d){{6,12}}(?!\d)", re.I)
_LOOSE_PHONE = re.compile(r"\+?\(?\d[\d \t().\-–]{6,}\d")
_BIRTH_OR_ID = re.compile(
    rf"\b(?:d\.?o\.?b|born|birth|age|n?ric|my\s?kad|i\.?/?c|passport|gender|sex|{_LABEL}|fax|"
    r"e-?mail|notice)\b",
    re.I,
)
_PERSONAL = frozenset(
    ["male", "female", "single", "married", "divorced", "widowed", "chinese", "malay", "indian", *DEMONYMS]
)
_MIN_DIGITS = 7  # fewer is a year, an amount or a room, not a phone number


# "Grew sales +35 2019 to 2021": a figure and years, not a number to call.
_FIGURE_AND_YEARS = re.compile(r"\+\s?\d{1,2}\s+(?:19|20)\d{2}\s*(?:-|–|to)\s*(?:19|20)\d{2}", re.I)


def _digits(text: str) -> str:
    return re.sub(r"\D", "", text)


def is_number_not_date(text: str) -> bool:
    """Whether a "dates" cell is really a phone or an identity number:
    nothing but digits and their dashes, more of them than its dates use up."""
    bare = re.sub(rf"\b{_LABEL}\b\.?\s*(?:no\b\.?)?\s*[:：]?", " ", text, flags=re.I)
    bare = EMAIL_RE.sub(" ", _TO.sub("-", bare)).strip()
    if re.search(r"\+\s?\(?\d", bare):
        return True
    if not _ONLY_NUMBERS.fullmatch(bare) or len(_digits(bare)) < _MIN_DIGITS:
        return False
    if _LANDLINE.fullmatch(bare):
        return True
    return len(_digits(_NUMBER_DATE_RE.sub(" ", bare))) >= 3


def is_job(row: dict[str, Any]) -> bool:
    """Whether a line CV Studio reads as "dates | company | role" is one, not
    the candidate's contact details or particulars ("+60 12-345 6789 | email
    | Malaysia", "DOB 12-03-1990 | Single | Malaysian")."""
    dates, company, title = (str(row.get(k) or "").strip() for k in ("date_range", "company", "title"))
    if is_number_not_date(dates) or _BIRTH_OR_ID.search(dates) or EMAIL_RE.search(dates):
        return False
    if company and not Contacts().out_of(company):  # it names nothing but a way to reach someone
        return False
    return not any(cell.lower().strip(" .") in _PERSONAL for cell in (company, title))


def only_jobs(rows_of: Callable[..., list[dict[str, Any]]]) -> Callable[..., list[dict[str, Any]]]:
    """CV Studio's reader of job lines, giving only the lines that are jobs."""

    def reader(*args: Any, **kwargs: Any) -> list[dict[str, Any]]:
        return [row for row in rows_of(*args, **kwargs) if is_job(row)]

    return reader


# What is left round a detail taken out (GONE marks where): its label, then
# the marks between fields with nothing between them any more.
GONE = "\x00"
_DANGLING = re.compile(
    rf"\b(?:{_LABEL}|e-?mail(?:\s*(?:address|id))?|linked\s?in(?:\s*(?:profile|url))?|facebook|instagram|telegram|"
    rf"twitter|line|wechat|skype|contact(?:\s*details)?)\b\.?\s*(?:no\b\.?|number)?\s*[:：\-–]?\s*{GONE}",
    re.I,
)
_BRACKETS = re.compile(rf"[(\[]\s*{GONE}[\s,;/|{GONE}]*[)\]]")
_BETWEEN = re.compile(rf"(?P<before>\s*[|·•,;/]\s*)?{GONE}(?:\s*{GONE})*(?P<after>\s*[|·•,;/]\s*)?")
# A sentence that only said how to reach the candidate says nothing once that is gone.
_REACH_WORDS = re.compile(
    r"(?:a|address|and|at|below|by|call|can|cell|connect|contact(?:ed)?|details|do|drop|e-?mail|feel|for|free|"
    r"get|hesitate|home|hp|i|in|info(?:rmation)?|is|linkedin|mail|me|message|mobile|my|no|not|number|on|or|"
    r"phone|please|profile|reach(?:able|ed)?|send|tel|text|the|this|through|to|touch|url|via|whatsapp|with|you)"
)


@dataclass(frozen=True)
class Contacts:
    """What is known to be the candidate's: numbers as bare digits, without
    the country's code or the 0 in front, so "012-345 6789" is "+60 12 345 6789"."""

    phones: frozenset[str] = field(default_factory=frozenset)
    handles: frozenset[str] = field(default_factory=frozenset)

    @classmethod
    def of(cls, cv: dict[str, Any], source: str = "") -> Contacts:
        """From the CV's own data, and from the CV they sent (its text)."""
        phones: set[str] = set()
        handles: set[str] = set()
        candidate = cv.get("candidate")
        if isinstance(candidate, dict):
            for part in re.split(r"[/,;|]|\bor\b", str(candidate.get("phone") or "")):
                phones |= _core(part)
            handles |= _handles(str(candidate.get("linkedin") or ""))
        for line in str(source or "").splitlines():
            handles |= _handles(line)
            phones |= _phones_on(line)
        return cls(frozenset(phones), frozenset(handles))

    def _patterns(self) -> Iterable[re.Pattern[str]]:
        between = r"(?:[\s().\-–—]|\bto\b)*"
        for number in self.phones:
            yield re.compile(
                r"(?<![\d.])(?:\(?\+?\s?\(?\d{1,3}\)?"
                + between
                + r")?(?:\(?0\)?"
                + between
                + ")?"
                + between.join(number)
                + r"(?!\d)",
                re.I,
            )
        for handle in self.handles:
            yield re.compile(r"(?<![\w-])" + re.escape(handle) + r"(?![\w-])", re.I)

    def out_of(self, text: str) -> str:
        """The text without contact details, tidied; "" when it said nothing else."""
        found = 0

        def gone(match: re.Match[str]) -> str:
            nonlocal found
            if _NOT_THEIRS.search(match.group(0)) or _FIGURE_AND_YEARS.fullmatch(match.group(0)):
                return match.group(0)
            found += 1
            return GONE

        def number_gone(match: re.Match[str]) -> str:
            nonlocal found
            if not is_number_not_date(match.group("n")):
                return match.group(0)
            found += 1
            return GONE

        out = LINK_RE.sub(gone, EMAIL_RE.sub(gone, text))
        for pattern in self._patterns():
            out = pattern.sub(gone, out)
        out = _LABELLED_PHONE.sub(number_gone, _PLUS_PHONE.sub(gone, out))
        if not found:
            return text
        out = _BRACKETS.sub(GONE, _DANGLING.sub(GONE, out))
        # "a | GONE | b" is "a | b"; at an end the mark goes too (strip below).
        out = _BETWEEN.sub(lambda m: m.group("before") or m.group("after") or " ", out)
        out = re.sub(r"\s+([,.;:)])", r"\1", re.sub(r"[ \t]{2,}", " ", out)).strip(" \t|·•,;/–—")
        words = re.findall(r"[a-z][a-z\-]*", out.lower())
        return "" if all(_REACH_WORDS.fullmatch(w) for w in words) and not _digits(out) else out

    def shown_in(self, text: str) -> list[str]:
        """The kinds of contact detail a text shows: "email", "phone", "link"."""
        kinds = []
        if EMAIL_RE.search(text):
            kinds.append("email")
        numbers = [m.group("n") for m in _LABELLED_PHONE.finditer(text)]
        phones = [p for p in self._patterns() if p.search(text)] if self.phones or self.handles else []
        plus = [m for m in _PLUS_PHONE.finditer(text) if not _FIGURE_AND_YEARS.fullmatch(m.group(0))]
        if plus or phones or any(is_number_not_date(n) for n in numbers):
            kinds.append("phone")
        if any(not _NOT_THEIRS.search(m.group(0)) for m in LINK_RE.finditer(text)):
            kinds.append("profile link")
        return kinds


def _core(number: str) -> set[str]:
    """The digits every writing of a number shares: without +60 or 0."""
    digits = _digits(number)
    if len(digits) < _MIN_DIGITS:
        return set()
    if number.strip().lstrip("(").startswith("+") or len(digits) > 10:
        for size in (2, 3, 1):  # +60, +852, +1
            rest = digits[size:].lstrip("0")
            if len(rest) >= _MIN_DIGITS:
                return {rest}
    return {digits.lstrip("0")} if len(digits.lstrip("0")) >= _MIN_DIGITS else set()


def _handles(text: str) -> set[str]:
    out = set()
    for m in re.finditer(r"linkedin\.com/(?:in|pub)/([\w\-%.]+)", text, re.I):
        handle = m.group(1).strip("-./").lower()
        if len(handle) > 5:
            out.add(handle)
    return out


def _phones_on(line: str) -> set[str]:
    """The numbers of a line that says how to reach someone: with a label, a
    "+", an email or a link beside it, or little else on it."""
    line = ID_NUMBER_RE.sub(" ", line)
    alone = len(re.findall(r"[A-Za-z]{2,}", line)) <= 3
    contact = bool(EMAIL_RE.search(line) or LINK_RE.search(line))
    out: set[str] = set()
    for m in _LOOSE_PHONE.finditer(line):
        labelled = re.search(rf"\b{_LABEL}\b[^\d+]{{0,6}}$", line[: m.start()], re.I)
        if (alone or contact or labelled or m.group(0).startswith("+")) and is_number_not_date(m.group(0)):
            out |= _core(m.group(0))
    return out


# The candidate's own details, kept in the data and printed nowhere.
_KEPT = frozenset(["name", "email", "phone", "linkedin", "address"])


def _walk(value: Any, known: Contacts) -> Any:
    if isinstance(value, str):
        return known.out_of(value)
    if isinstance(value, list):
        out = [(item, _walk(item, known)) for item in value]
        return [new for old, new in out if new not in ("", {}) or old in ("", {})]
    if isinstance(value, dict):
        return {k: v if str(k).startswith("_") else _walk(v, known) for k, v in value.items()}
    return value


def _has_duties(entry: dict[str, Any]) -> bool:
    return any(role.get("bullets") for role in entry.get("roles") or [] if isinstance(role, dict))


def _is_contact_line(entry: dict[str, Any], known: Contacts) -> bool:
    """A job (or a school) that is really a line of contact details: its dates
    are a phone number, or its name is only a way to reach someone."""
    if _has_duties(entry):
        return False
    if is_number_not_date(str(entry.get("date_range") or "")):
        return True
    name = str(entry.get("company") or entry.get("institution") or "").strip()
    return bool(name) and not known.out_of(name)


def swept(cv: dict[str, Any], source: str = "") -> dict[str, Any]:
    """A copy of the CV without the candidate's contact details in anything
    the Word template prints. Sweeping it again changes nothing."""
    known = Contacts.of(cv, source)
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
                continue
            if isinstance(entry, dict) and is_number_not_date(str(entry.get("date_range") or "")):
                entry["date_range"] = ""
            kept.append(entry)
        out[key] = kept
    for key, value in out.items():
        if key == "candidate" and isinstance(value, dict):
            for name, given in value.items():
                if name not in _KEPT and isinstance(given, str | list):
                    # Empty, the renderer takes the first job's company and title.
                    value[name] = "" if given in gone and given else _walk(given, known)
        elif not str(key).startswith("_"):
            out[key] = _walk(value, known)
    return out


def left_in(text: str, cv: dict[str, Any], source: str = "") -> list[str]:
    """What a finished Word file's text still shows of how to reach the
    candidate, line by line: two lines read as one could look like a number."""
    known = Contacts.of(cv, source)
    return list(dict.fromkeys(kind for line in text.splitlines() for kind in known.shown_in(line)))
