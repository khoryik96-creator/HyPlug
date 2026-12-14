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
from .vocab import is_place, is_sentence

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
    """A LinkedIn profile PDF: its profile link, and work history dated LinkedIn's way."""
    if not any("linkedin.com/in/" in x.text.lower() for x in lines):
        return False
    return sum(1 for x in lines if x.section == "experience" and _dated(x.text)) >= 2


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
    return is_sentence(t) or t.endswith((".", ":", ";")) or t[:1].islower() or len(t) > 80


def linkedin_jobs(lines: list[Line]) -> list[tuple[str | None, str | None, DateRange]] | None:
    """The jobs of a LinkedIn profile PDF (title, company, dates); None when it is not one."""
    if not is_linkedin_pdf(lines):
        return None
    section = [x.text for x in lines if x.section == "experience" and not x.heading]
    jobs: list[tuple[str | None, str | None, DateRange]] = []
    group: str | None = None  # the company several roles sit under
    after = -1  # the previous job's last line of its own: its dates, or its place below them
    for i, text in enumerate(section):
        if not _dated(text):
            continue
        dates = find_range(text)
        if dates is None:
            continue
        first = i - 1
        while first - 1 > after and _wrapped(section[first - 1]) and i - first < 3:
            first -= 1
        title = None
        if first > after:
            title = section[first]
            for line in section[first + 1 : i]:
                title = _join(title, line)
        above = first - 1
        company: str | None = None
        if above > after and _IN_TOTAL.match(section[above].strip()):
            company = group = section[above - 1].strip() if above - 1 > after else None
        elif above > after and not _described(section[above]):
            company, group = section[above].strip(), None
        else:  # straight after the last role's dates and place, or its description: the same company
            company = group
        jobs.append((title.strip() if title else None, company, dates))
        after = i + 1 if i + 1 < len(section) and _place(section[i + 1]) else i
    return jobs
