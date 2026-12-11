"""Reading profile details out of a CV's text.

Each value comes with the exact CV text it was read from (`quote`). The Go
side keeps only values whose quote it finds in the saved CV text, so any
reader added later (an AI model, a better rule) is checked the same way.
"""

from __future__ import annotations

from ..contracts import ParsedEducation, ParsedJob, ParsedProfile, SourcedText
from . import contacts
from .education import education
from .experience import experience
from .file_title import title_from_file_name
from .layout import read_lines
from .names import name
from .residence import home_country, residence_country
from .skills import skills

PARSER = "rules@15"


def _sourced(found: tuple[str, str] | None) -> SourcedText | None:
    if not found or not found[0].strip() or not found[1].strip():
        return None
    value, quote = found
    return SourcedText(value=value.strip()[:300], quote=quote.strip()[:1000])


def _text(value: str | None) -> SourcedText | None:
    return _sourced((value, value)) if value else None


def newest(jobs: list[ParsedJob]) -> ParsedJob:
    """The current job: the first marked current, else the one that started
    last, else the first listed (a CV may list its jobs oldest first)."""
    current = [j for j in jobs if j.current]
    if current:
        return current[0]
    dated = [j for j in jobs if j.startDate]
    return max(dated, key=lambda j: j.startDate or "") if dated else jobs[0]


def parse_cv(text: str, file_name: str | None = None) -> ParsedProfile:
    """The details in a CV's text; file_name (often the candidate's name) helps find the name."""
    lines = read_lines(text)
    email, linkedin = contacts.email(lines), contacts.linkedin(lines)
    phone, place = contacts.phone(lines), contacts.location(lines)
    lives = residence_country(lines, place, phone)
    found = experience(lines)
    jobs = [
        ParsedJob(
            title=_text(job.title),
            company=_text(job.company),
            dates=_text(job.dates.quote),
            startDate=job.dates.start,
            endDate=job.dates.end,
            current=job.dates.current,
        )
        for job in found
    ]
    full_name = _sourced(name(lines, email and email[0], linkedin and linkedin[0], file_name))
    if jobs and all(j.title is None for j in jobs):
        # No job has a title in the CV: the current one takes the file name's (file_title.py).
        newest(jobs).title = _text(title_from_file_name(file_name, full_name.value if full_name else None))
    schools = [
        ParsedEducation(
            qualification=_text(s.qualification),
            institution=_text(s.institution),
            dates=_text(s.dates),
            endYear=s.end_year if s.end_year and 1950 <= s.end_year <= 2100 else None,
        )
        for s in education(lines)
    ]
    return ParsedProfile(
        parser=PARSER,
        fullName=full_name,
        email=_sourced(email),
        phone=_sourced(phone),
        linkedinUrl=_sourced(linkedin),
        location=_sourced(place),
        nationality=_sourced(contacts.nationality(lines) or home_country(lines, lives)),
        residenceCountry=_sourced(lives),
        industry=None,  # Go classifies grounded, date-selected employer evidence.
        noticePeriod=_sourced(contacts.notice_period(lines)),
        skills=[s for s in (_sourced(x) for x in skills(lines)) if s],
        experience=jobs,
        education=schools,
        dropped=0,
    )
