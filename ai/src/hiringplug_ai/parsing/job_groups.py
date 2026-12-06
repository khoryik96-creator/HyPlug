"""An employer written once over several roles.

"Dell Global Business Center Sdn Bhd, Cyberjaya | May 2010 – Oct 2026" then
"Database Engineer Sr. Advisor   May 2021 – Oct 2026" and earlier roles, each
with its own dates and no employer: the first line is the employer's span,
not a job; the roles under it, inside that span, are at that employer.
"""

from __future__ import annotations

import re
from dataclasses import replace
from itertools import pairwise
from typing import TYPE_CHECKING

from .vocab import COMPANY_RE, LEGAL_SUFFIX_RE, ROLE_RE

if TYPE_CHECKING:
    from .experience import Job


def _within(start: str | None, outer: tuple[str | None, str | None, bool]) -> bool:
    """Whether a role starting at start falls inside an employer's span (YYYY or YYYY-MM)."""
    o_start, o_end, o_current = outer
    if not start or not o_start:
        return False
    if start[: len(o_start)] < o_start[: len(start)]:
        return False
    return o_current or not o_end or start[: len(o_end)] <= o_end[: len(start)]


def with_employers(jobs: list[Job]) -> list[Job]:
    """jobs with each employer's span folded into the untitled roles under it."""
    out: list[Job] = []
    i = 0
    while i < len(jobs):
        head = jobs[i]
        span = (head.dates.start, head.dates.end, head.dates.current)
        roles = []
        j = i + 1
        while (
            j < len(jobs)
            and jobs[j].title
            and jobs[j].company in (None, head.company)  # a role naming the same employer continues the run
            and _within(jobs[j].dates.start, span)
        ):
            roles.append(jobs[j])
            j += 1
        if head.company and not head.title and any(r.company is None for r in roles):
            out.extend(replace(r, company=head.company) for r in roles)
            i = j
            continue
        out.append(head)
        i += 1
    return out


def _span_within(inner: Job, outer: Job) -> bool:
    """Whether a job's dates lie inside another's (from its start to its end)."""
    span = (outer.dates.start, outer.dates.end, outer.dates.current)
    if not _within(inner.dates.start, span):
        return False
    if inner.dates.current:
        return outer.dates.current
    return _within(inner.dates.end, span)


_ASIDE = re.compile(r"\s*\([^)]*\)?")  # "(React Native, Expo, TypeScript)", cut off or whole
# A level after a title: "Software Engineer III", "Senior Engineer 2", "Analyst, Sr."
_LEVEL = re.compile(r"(?i)^(?:i{1,3}|iv|v|\d{1,2}|sr|jr|senior|junior|level)\.?$")
_DASH = re.compile(r"\s[-–—]\s")  # "Senior Manager - Operations"


def _ends_in_a_role(words: list[str]) -> bool:
    while words and _LEVEL.match(words[-1]):
        words = words[:-1]
    if not words:
        return False
    return any(ROLE_RE.fullmatch(w) for w in words[-1].strip(".").split("-"))  # "Co-founder"


def role_title(title: str | None) -> bool:
    """A job's title, not a project's name: it ends in a role ("Senior iOS
    Developer, Mobile Platform", "Software Engineer III", "Co-founder") or
    names one over its field ("Head of Finance", "Senior Manager -
    Operations"); "AI developer tooling" and "Mindvalley iOS app" do not."""
    if not title:
        return False
    head = _ASIDE.sub(" ", title).split(",")[0].split(":")[-1]
    parts = [p.split() for p in _DASH.split(head)]
    if any(_ends_in_a_role(words) for words in parts):
        return True
    words = head.split()
    return any(ROLE_RE.fullmatch(w) and nxt.lower() in ("of", "for", "to") for w, nxt in pairwise(words))


def _own_employer(job: Job) -> bool:
    """Whether a job names an employer of its own: one written like a firm's
    name, or one its own dated line sets apart ("Barista — Kopi Sampel",
    "Tutor at Kumon") that is not a list ("· React Native, Expo ·"). Not a
    name split off a list in its title ("AI products: ChatBuddy, LearnBuddy",
    "(React Native, Expo)"), nor one taken from a line nearby ("Kotlin,
    Compose" under "AI developer tooling"; the job's own employer on the line
    under its title)."""
    if not job.company:
        return False
    if COMPANY_RE.search(job.company) or LEGAL_SUFFIX_RE.search(job.company):
        return True
    return job.apart and "," not in job.company


def without_projects(jobs: list[Job]) -> list[Job]:
    """jobs without the projects listed under a job as if they were jobs:
    "AI products: BlinkLife (React Native, Expo) · 06/2026 – Present" under
    "Senior iOS Developer — Mindvalley · 07/2024 – Present": dated inside it,
    with no role and no employer of its own."""
    out: list[Job] = []
    for job in jobs:
        holder = next((o for o in reversed(out) if o.company and role_title(o.title)), None)
        if (
            holder
            and _span_within(job, holder)
            and not role_title(job.title)
            and not _own_employer(job)
        ):
            continue
        out.append(job)
    return out
