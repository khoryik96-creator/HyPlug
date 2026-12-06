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

from .job_parts import EMPLOYMENT, EVENT, WORK_TITLE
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


# Technologies after a project's name ("ChatBuddy · Swift", "BlinkLife — SwiftUI"): never its employer.
_TECH = (
    r"(?:swift(?:ui)?|uikit|appkit|combine|core\s*data|realm|rxswift|objective-c|kotlin(?:\s*multiplatform)?|"
    r"java(?:script)?|typescript|python|golang|go|rust|ruby(?:\s+on\s+rails)?|rails|php|laravel|dart|flutter|"
    r"react(?:\s*native|\.?js)?|next\.?js|vue(?:\.?js)?|nuxt(?:\.?js)?|angular(?:js)?|svelte|node(?:\.?js)?|"
    r"express(?:\.?js)?|nest\.?js|django|flask|fastapi|(?:java\s+)?spring(?:\s*boot)?|(?:asp\s*)?\.net(?:\s*core)?|"
    r"c#|c\+\+|expo|firebase|supabase|aws|azure|gcp|docker|kubernetes|k8s|terraform|postgres(?:ql)?|mysql|"
    r"mongodb|redis|graphql|sqlite|(?:jetpack\s*)?compose|unity|tensorflow|pytorch|langchain|xamarin|ionic|"
    r"android|ios|html5?|css3?|tailwind(?:\s*css)?|figma|kafka|elasticsearch|spark|airflow|webrtc|llms?|"
    r"power\s*bi|tableau)"
)
# One with its version or what it ran on: "Swift 5", "iOS 17", "React Native (Expo)" (never a
# year: "Expo 2020" is an event).
_ONE_TECH = rf"{_TECH}(?:\s*v?\d{{1,2}}(?:\.\d+)*\+?)?(?:\s*\([^)]*\))?"
_STACK = re.compile(rf"{_ONE_TECH}(?:\s*[/+&]\s*{_ONE_TECH})*", re.IGNORECASE)
_VERSIONED = re.compile(r"\s*\([^)]*\)|(?<!\d)\s*v?\d{1,2}(?:\.\d+)*\+?$")


def technology(name: str, skills: frozenset[str] = frozenset()) -> bool:
    """A technology or a stack of them ("SwiftUI + Combine"), or a stack with one the CV lists
    among its skills ("Hasura 2 + Swift"); a single name it lists ("Shopee") may be an employer."""
    if _STACK.fullmatch(name):
        return True
    parts = [_VERSIONED.sub("", p).strip().lower() for p in re.split(r"\s*[/+&]\s*", name)]
    known = [bool(_STACK.fullmatch(p)) for p in parts]
    return len(parts) > 1 and any(known) and all(k or p in skills for p, k in zip(parts, known, strict=True))


# Under a side job's title, a project's tagline or a sub-heading, never an employer: a figure, a
# link, a label ("Stack: Swift"), "Personal project", "Open source", "Wallet app for SMEs".
_NOT_A_NAME = re.compile(
    r"[\d:/@]|\w\.\w|\b(?:projects?|internal|personal|side|open[-\s]?source|team|app|tools?|highlights?|"
    r"selected|notable|awards?|stack|users|downloads)\b",
    re.IGNORECASE,
)
_HOW_HELD = re.compile(r"self[-\s]?employed|online|weekends?", re.IGNORECASE)  # "Online": no employer
_JOINING = frozenset({"&", "and", "of", "the", "de"})


def _a_name(text: str) -> bool:
    """Written as a name: every word capitalised but its joining words ("Kopi Sampel", "Kopi & Co"),
    not words ("Made coffee for customers", "Weekends only"), nor how a job is held ("Online")."""
    return (
        not _NOT_A_NAME.search(text)
        and not (EMPLOYMENT.fullmatch(text) or _HOW_HELD.fullmatch(text))
        and not text.endswith(".")  # a sentence's full stop ("Built it.")
        and all(w.lower() in _JOINING or w.lstrip("(\"'\u2018\u201c")[:1].isupper() for w in text.split())
    )


def _own_employer(job: Job, holder: Job, skills: frozenset[str]) -> bool:
    """Whether a job dated inside holder names an employer of its own: one
    written like a firm's name; or one, not a list ("· React Native, Expo ·")
    nor a technology ("ChatBuddy · Swift 5", "Hasura 2 + Swift"), that
    its own dated line sets apart ("Barista — Kopi Sampel", "Tutor at Kumon");
    or, for a side job's title ("Part-time Barista | dates", not "Weekend
    project"), a name alone on the line next to its dates as holder's
    employer is ("Kopi Sampel", not "Made coffee for customers"; under
    "Software Engineer II | dates" over "Contoh Apps"). Not a name split off a
    list in its title ("AI products: ChatBuddy, LearnBuddy"), nor one taken
    from another line nearby ("Kotlin, Compose" under "AI developer tooling";
    holder's employer; a project's tagline or a sub-heading)."""
    company = job.company
    if not company:
        return False
    if COMPANY_RE.search(company) or LEGAL_SUFFIX_RE.search(company):
        return True
    if "," in company or technology(company, skills):
        return False
    if job.apart:
        return True
    title = job.title or ""
    return (
        job.beside
        and holder.beside
        and company != holder.company
        and bool(WORK_TITLE.match(title))
        and not EVENT.search(title)
        and _a_name(company)
    )


def without_projects(jobs: list[Job], skills: frozenset[str] = frozenset()) -> list[Job]:
    """jobs without the projects listed under a job as if they were jobs:
    "AI products: BlinkLife (React Native, Expo) · 06/2026 – Present" under
    "Senior iOS Developer — Mindvalley · 07/2024 – Present": dated inside it,
    with no role and no employer of its own. skills: the CV's, in lowercase."""
    out: list[Job] = []
    for job in jobs:
        holder = next((o for o in reversed(out) if o.company and role_title(o.title)), None)
        if (
            holder
            and _span_within(job, holder)
            and not role_title(job.title)
            and not _own_employer(job, holder, skills)
        ):
            continue
        out.append(job)
    return out
