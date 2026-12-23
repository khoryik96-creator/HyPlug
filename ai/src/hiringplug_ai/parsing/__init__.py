"""Reading profile details out of a CV's text.

Each value comes with the exact CV text it was read from (`quote`). The Go
side keeps only values whose quote it finds in the saved CV text, so any
reader added later (an AI model, a better rule) is checked the same way.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

from ..contracts import CvReadingConfidence, ParsedEducation, ParsedJob, ParsedProfile, SourcedText
from . import contacts
from .choice import Choice
from .education import education
from .experience import experience
from .file_title import title_from_file_name
from .home import home_country
from .layout import Line, read_lines
from .location import location_choices
from .names import name_choices
from .pick import Picker
from .residence import residence_choices
from .skills import skills
from .work_pass import work_pass_choices

if TYPE_CHECKING:  # learned/ reads with parsing/, so parsing/ does not import it
    from ..learned.model import Learned

PARSER = "rules@17"


def _sourced(found: tuple[str, str] | None) -> SourcedText | None:
    if not found or not found[0].strip() or not found[1].strip():
        return None
    value, quote = found
    return SourcedText(value=value.strip()[:300], quote=quote.strip()[:1000])


def _text(value: str | None) -> SourcedText | None:
    return _sourced((value, value)) if value else None


# A word hyphenated over two lines: "AI Forward- Deployed" reads "AI Forward-Deployed".
_HYPHEN_WRAP = re.compile(r"(?<=[^\W\d_])- (?=[^\W\d_])")


def _title(value: str | None) -> SourcedText | None:
    """A job title, a word hyphenated over two lines made whole again (its quote as written)."""
    return _sourced((_HYPHEN_WRAP.sub("-", value), value)) if value else None


def newest(jobs: list[ParsedJob]) -> ParsedJob:
    """The current job: the first marked current, else the one that started
    last, else the first listed (a CV may list its jobs oldest first)."""
    current = [j for j in jobs if j.current]
    if current:
        return current[0]
    dated = [j for j in jobs if j.startDate]
    return max(dated, key=lambda j: j.startDate or "") if dated else jobs[0]


def read_people(lines: list[Line], file_name: str | None, learned: Learned | None = None) -> Picker:
    """Who the CV is about, field by field, each picked among the reader's
    own values (with learned weights when the job brought them); the picks
    are in the returned picker's `picked`."""
    pick = Picker(lines, learned, file_name)
    email = pick("email", contacts.email_choices(lines))
    linkedin = contacts.linkedin(lines)
    phone = pick("phone", contacts.phone_choices(lines))
    place = pick("location", location_choices(lines))
    stated = contacts.nationality_choices(lines)
    lives = pick("residenceCountry", residence_choices(lines, place, phone), nationality=_code(stated))
    nationality = pick("nationality", stated, residence=lives and lives[0])
    pick.picked = {
        "email": email,
        "linkedinUrl": linkedin,
        "phone": phone,
        "location": place,
        "residenceCountry": lives,
        # Only what the CV states: a nationality written in it, or the one
        # country all of it is about (home_country); never a guess from a name.
        "nationality": nationality or home_country(lines, lives, place, phone),
        "fullName": pick(
            "fullName", name_choices(lines, email and email[0], linkedin and linkedin[0], file_name)
        ),
        "workPass": pick("workPass", work_pass_choices(lines)),
    }
    return pick


def _code(stated: list[Choice]) -> str | None:
    return stated[0].value if stated else None


def parse_cv(text: str, file_name: str | None = None, learned: Learned | None = None) -> ParsedProfile:
    """The details in a CV's text; file_name (often the candidate's name) helps find the name;
    learned (the server's learned weights) picks among the rules' values."""
    lines = read_lines(text)
    pick = read_people(lines, file_name, learned)
    got = pick.picked
    found = experience(lines)
    jobs = [
        ParsedJob(
            title=_title(job.title),
            company=_text(job.company),
            dates=_text(job.dates.quote),
            startDate=job.dates.start,
            endDate=job.dates.end,
            current=job.dates.current,
        )
        for job in found
    ]
    full_name = _sourced(got["fullName"])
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
    used = learned is not None
    return ParsedProfile(
        parser=f"{PARSER}+{learned.name}" if learned is not None else PARSER,
        fullName=full_name,
        email=_sourced(got["email"]),
        phone=_sourced(got["phone"]),
        linkedinUrl=_sourced(got["linkedinUrl"]),
        location=_sourced(got["location"]),
        nationality=_sourced(got["nationality"]),
        residenceCountry=_sourced(got["residenceCountry"]),
        industry=None,  # Go classifies grounded, date-selected employer evidence.
        noticePeriod=_sourced(contacts.notice_period(lines)),
        skills=[s for s in (_sourced(x) for x in skills(lines)) if s],
        experience=jobs,
        education=schools,
        dropped=0,
        workPass=_sourced(got["workPass"]),
        confidence=CvReadingConfidence(**pick.confidence) if used and pick.confidence else None,
    )
