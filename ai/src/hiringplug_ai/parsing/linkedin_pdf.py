"""Work history of a LinkedIn profile saved as PDF ("Save to PDF" on a profile).

LinkedIn writes every job the same way, so it is read by that layout rather
than guessed at:

    OCBC Bank                                   <- the company
    Executive Director (Enterprise Architecture -   <- the title, on one line or
    Group Technology Architecture                      wrapped over two or three
    March 2022 - August 2025 (3 years 6 months)  <- its dates and how long
    Singapore                                    <- where (optional)
    Led several ...                              <- what was done

Several roles at one company sit under it, with the time there in total:

    Maybank
    5 years 2 months
    Senior Manager
    January 2021 - Present (4 years)
    ...
    Manager
    March 2019 - January 2021 (1 year 11 months)
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

from .dates import find_range
from .job_groups import role_title
from .layout import heading_key, is_bullet
from .vocab import LEGAL_SUFFIX_RE, is_place, is_sentence

if TYPE_CHECKING:
    from .dates import DateRange
    from .layout import Line

_HOW_LONG = r"(?:less than a year|\d+ years?(?: \d+ months?)?|\d+ months?)"
_DATED = re.compile(rf"^\s*\(\s*{_HOW_LONG}\s*\)\s*$", re.IGNORECASE)  # what is left of a job's dates line
_IN_TOTAL = re.compile(rf"^{_HOW_LONG}$", re.IGNORECASE)  # a company's total over its roles
# A title wrapped onto the next line: "... (Principal AI Architect & AI Forward-", "Executive Director -".
_WRAPPED = re.compile(r"(?:[-–&,/+(]|\b(?:of|and|at|for|in|the|to|with))$", re.IGNORECASE)


def _dated(text: str) -> bool:
    found = find_range(text)
    return found is not None and bool(_DATED.match(text.replace(found.quote, "", 1)))


def is_linkedin_pdf(lines: list[Line]) -> bool:
    """A LinkedIn profile PDF: its profile link, LinkedIn's own marks (the
    link's "(LinkedIn)", or its sidebar's Contact, Top Skills and Languages),
    and work history dated LinkedIn's way. A CV with a LinkedIn link and
    "(2 years)" after its dates is not one."""
    return (
        linkedin_marked(lines) and sum(1 for x in lines if x.section == "experience" and _dated(x.text)) >= 2
    )


def linkedin_marked(lines: list[Line]) -> bool:
    """A CV with LinkedIn's own marks: its profile link and "(LinkedIn)", or its sidebar's headings."""
    if not any("linkedin.com/in/" in x.text.lower() for x in lines):
        return False
    marked = any("(linkedin)" in x.text.lower() for x in lines)
    return marked or len({heading_key(x.text) for x in lines if x.heading} & _SIDEBAR) >= 2


_SIDEBAR = {"contact", "top skills", "languages"}
_MARK = re.compile(r"(?i)^\s*(?:\(linkedin\)|\S*linkedin\.com/in/\S*(?:\s*\(linkedin\))?)\s*$")


def _unbalanced(text: str) -> bool:
    return text.count("(") > text.count(")")


def _wrapped(text: str) -> bool:
    return bool(_WRAPPED.search(text.rstrip())) or _unbalanced(text)


def _join(first: str, second: str) -> str:
    """Two lines of a title as the CV's text has them (the quote HyPlug checks it by);
    parse_cv shows "Forward- Deployed" as "Forward-Deployed"."""
    return f"{first.rstrip()} {second.strip()}"


_AREA = re.compile(
    r"^greater\s+|\s+(?:metropolitan\s+)?area$|\s*·\s*(?:on-site|hybrid|remote)$", re.IGNORECASE
)


def _place(text: str) -> bool:
    """Where a job was: "Singapore", "Greater Kuala Lumpur", "Jakarta Metropolitan Area"."""
    return is_place(_AREA.sub("", text.strip()))


def _described(text: str) -> bool:
    """A line of what was done, not a company's name."""
    t = text.strip()
    return is_sentence(t) or t.endswith((".", ":", ";")) or t[:1].islower() or len(t) > 80 or is_bullet(t)


_SMALL = {
    "of",
    "and",
    "the",
    "for",
    "in",
    "at",
    "to",
    "with",
    "on",
    "a",
    "an",
    "&",
    "de",
    "da",
    "bin",
    "binti",
}


def _prose(text: str) -> bool:
    """A phrase in sentence case ("Digital transformation programme"): what was done, not a title."""
    return any(w.isalpha() and w.islower() and w not in _SMALL for w in text.split()[1:])


def _title_after(block: list[str], group: str | None) -> tuple[str | None, str | None, bool]:
    """The title and company of a job from the lines between the previous
    job's end and its dates: the first the company and the rest the title,
    or, under a company's total time ("5 years 2 months"), the company above
    it; a title alone (or a wrapped one) is a role at the company before.
    Also whether a new company starts here."""
    if not block:
        return None, group, False
    total = next((n for n, t in enumerate(block) if _IN_TOTAL.match(t.strip())), None)
    if total is not None:
        title = _joined(block[total + 1 :])
        return title, (block[total - 1].strip() if total else None), True
    if group is not None:
        while len(block) > 1 and _prose(block[0]) and not _wrapped(block[0]):
            block = block[1:]  # the last role's description in a phrase
        if len(block) == 1 or all(_wrapped(t) for t in block[:-1]):
            return _joined(block), group, False
    if len(block) == 1:
        return block[0].strip(), group, False
    return _joined(block[1:]), block[0].strip(), True


def _title_before(
    section: list[str], after: int, i: int, group: str | None
) -> tuple[str | None, str | None, bool]:
    """The title and company of a job read up from its dates, when the lines
    before them end with the previous job's description (whose lines can look
    like anything): the title is the line above the dates (with the lines it
    wraps from, up to three), its company the line above that, or, under a
    company's total time, the line above that; below a description, a role at
    the company before. Also whether a new company starts here."""
    first = i - 1
    while first - 1 > after and _wrapped(section[first - 1]) and i - first < 3:
        first -= 1
    title = _joined(section[first:i]) if first > after else None
    above = first - 1
    if above > after and _IN_TOTAL.match(section[above].strip()):
        return title, (section[above - 1].strip() if above - 1 > after else None), True
    if above > after and not _described(section[above]):
        return title, section[above].strip(), True
    return title, group, False


def _joined(block: list[str]) -> str | None:
    if not block:
        return None
    title = block[0]
    for line in block[1:]:
        title = _join(title, line)
    return title.strip()


def _swapped(jobs: list[tuple[str | None, str | None, DateRange]]) -> bool:
    """Read the wrong way round: the companies read as titles ("Senior
    Software Engineer" above "Awan Digital Sdn Bhd"), as on a CV that lists
    each job's title before its company."""
    wrong = sum(
        1
        for t, c, _ in jobs
        if (role_title(c) and not role_title(t))
        or (LEGAL_SUFFIX_RE.search(t or "") and not LEGAL_SUFFIX_RE.search(c or ""))
    )
    return wrong > 0 and wrong * 2 >= len(jobs)


def linkedin_jobs(lines: list[Line]) -> list[tuple[str | None, str | None, DateRange]] | None:
    """The jobs of a LinkedIn profile PDF (title, company, dates); None when it is not one."""
    if not is_linkedin_pdf(lines):
        return None
    section = [
        x.text
        for x in lines
        if x.section == "experience" and not x.heading and not _MARK.match(x.text)  # page 1's sidebar's rest
    ]
    jobs: list[tuple[str | None, str | None, DateRange]] = []
    group: str | None = None  # the company the roles sit under
    after = -1  # the previous job's last line of its own: its dates, or its place below them
    for i, text in enumerate(section):
        if not _dated(text) or (dates := find_range(text)) is None:
            continue
        block = section[after + 1 : i]
        if any(_described(t) for t in block):  # the previous job's description: read up from the dates
            title, company, new = _title_before(section, after, i, group)
        else:  # only this job's lines: the first its company, the rest its title
            title, company, new = _title_after(block, group)
        if new:
            group = company
        jobs.append((title, company, dates))
        after = i + 1 if i + 1 < len(section) and _place(section[i + 1]) else i
    return None if _swapped(jobs) else jobs
