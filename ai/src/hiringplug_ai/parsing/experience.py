"""Work history.

A job is anchored on its date range ("Jan 2020 – Present"). Its title and
company come from the rest of that line ("Accountant | ABC Sdn Bhd",
"Accountant at ABC Sdn Bhd", "ABC Sdn Bhd - Accountant (2020 - Present)"),
from labelled lines ("Company:", "Role:"), or from the short lines next to it.
Whether those lines come before or after the dates is decided once per CV,
from the first job: CVs keep one layout throughout.

Rules from Kano (company and role words, "Title at Company", company line
above a dated role) and from real CVs: durations such as "(2 years 3 months)",
places ("Kuala Lumpur, Malaysia", "India / Remote"), numbering ("1. Kuwait
Finance House"), "X client: Y" (X is the employer), and titles followed by a
duty ("Head of Sales - Lead the key account team").
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from .dates import DateRange, find_range
from .job_blocks import block_employer, contact_or_address, job_dates
from .job_groups import with_employers, without_projects
from .job_line import (
    AT,
    NUMBERING,
    OTHER_LABEL,
    STRONG_SPLIT,
    clean,
    from_text,
    headline,
    trim,
    without_places,
)
from .job_parts import is_school, kind, tidied
from .layout import Line
from .linkedin_pdf import linkedin_jobs
from .table_rows import by_columns, header_above
from .vocab import LEGAL_SUFFIX_RE, ROLE_RE

__all__ = ["Job", "experience", "from_text", "headline", "trim"]


@dataclass(frozen=True)
class Job:
    title: str | None
    company: str | None
    dates: DateRange
    apart: bool = False  # its employer a piece of its own dated line ("Barista — Kopi Sampel"): job_groups


_COMPANY_LABEL = re.compile(
    r"^(?:company(?:\s+name)?|employer|organi[sz]ation|syarikat)\s*[:：]\s*(.+)$", re.I
)
_TITLE_LABEL = re.compile(r"^(?:role|position|designation|job\s*title|title|jawatan)\s*[:：]\s*(.+)$", re.I)
_DURATION_LABEL = re.compile(r"^(?:duration|period)\s*[:：]", re.I)
_PART_LABEL = re.compile(r"^(?:clients?|customers?|vendors?)\s*[:：]", re.I)  # "Clients: a bank"
_DANGLING = re.compile(r"(?:\b(?:of|and|at|from|in|for|the)|[&,\-–])$", re.I)


def _labelled(window: list[str]) -> tuple[str | None, str | None]:
    title = company = None
    for text in window:
        if (m := _COMPANY_LABEL.match(text)) and not company:
            company = clean(m.group(1)) or None
        elif (m := _TITLE_LABEL.match(text)) and not title:
            title = clean(m.group(1)) or None
    return title, company


def _joined(texts: list[str]) -> list[str]:
    """Join wrapped lines: "Senior Advisor at Dell" + "Technologies", "University of" + "Malaya"."""
    out: list[str] = []
    for t in texts:
        if out and (_DANGLING.search(out[-1]) or (AT.search(out[-1]) and len(t.split()) <= 2)):
            out[-1] = f"{out[-1]} {t}"
        else:
            out.append(t)
    return out


_OPEN_RANGE = re.compile(r"(?:\b(?:19|20)\d\d|\b[a-z]{3,9}\.?)\s*(?:[-–—]|\bto)\s*\(?$", re.IGNORECASE)


def _unwrap_dates(lines: list[tuple[str, str]]) -> list[tuple[str, str]]:
    """ "Dell Technologies | May 2020 –" + "Present": a date range broken over two lines."""
    out: list[tuple[str, str]] = []
    for text, sec in lines:
        if (
            out
            and _OPEN_RANGE.search(out[-1][0])
            and not find_range(out[-1][0])
            and find_range(f"{out[-1][0]} {text}")
        ):
            out[-1] = (f"{out[-1][0]} {text}", out[-1][1])
        else:
            out.append((text, sec))
    return out


def _clear_job(text: str) -> bool:
    """A dated line that is plainly a job wherever it sits: "DBA | Acme Sdn. Bhd. | 2009 - 2011"
    (a sidebar or a page break can put work history under another heading)."""
    dates = find_range(text)
    if not dates:
        return False
    title, company, _ = from_text(text.replace(dates.quote, " ", 1))
    return bool(title and company and (LEGAL_SUFFIX_RE.search(company) or ROLE_RE.search(title)))


def experience(lines: list[Line]) -> list[Job]:
    if (linkedin := linkedin_jobs(lines)) is not None:  # LinkedIn's own layout, read as such
        return [Job(title=t, company=c, dates=d) for t, c, d in linkedin[:30]]
    tagged = _unwrap_dates([(x.text, x.section) for x in lines if not x.heading and x.section != "education"])
    anchors = [
        i for i, (t, sec) in enumerate(tagged) if job_dates(t) and (sec == "experience" or _clear_job(t))
    ]
    if not any(tagged[i][1] == "experience" for i in anchors):  # no dated work-history section
        tagged = [(t, sec) for t, sec in tagged if sec in ("", "other")]
        anchors = [i for i, (t, _) in enumerate(tagged) if job_dates(t)]
    if not anchors:
        return []
    section = [t for t, _ in tagged]
    # Dates first (title and company below them) when the first job starts with its dates.
    first = anchors[0]
    before = [t for t, sec in tagged[:first] if sec == tagged[first][1]][-3:]
    dates_first = not any(headline(t) for t in before)
    jobs: list[Job] = []
    for n, i in enumerate(anchors):
        start = anchors[n - 1] + 1 if n else 0
        end = anchors[n + 1] if n + 1 < len(anchors) else len(section)
        # Context stays within the job line's own section.
        while start < i and tagged[start][1] != tagged[i][1]:
            start += 1
        end = next((j for j in range(i + 1, end) if tagged[j][1] != tagged[i][1]), end)
        job = _job(section, i, start, end, dates_first=dates_first)
        if job:
            jobs.append(job)
    return without_projects(with_employers(jobs))[:30]


def _headlines(section: list[str], indexes: range) -> list[str]:
    """Consecutive short lines from the job line outwards, at most three."""
    out: list[str] = []
    for j in indexes:
        text = section[j]
        if contact_or_address(text):
            continue  # an employer's address or phone: never its title or name
        if not headline(text):
            # "Head of Sales - Lead and develop the key account team": the title before the duty.
            first = STRONG_SPLIT.split(text)[0]
            if first == text or not headline(first) or kind(clean(first)) != "title":
                break
            text = first
        out.append(text)
        if len(out) == 3:
            break
    return out


# A labelled line of a table row ("Location: Malaysia").
_ANY_LABEL = re.compile(r"^[A-Za-z][A-Za-z /&()-]{0,30}\s*[:：]\s*\S")


def _table_row(section: list[str], i: int, start: int) -> bool:
    """Whether line i is the "Duration:" line of a table row (tables.py): its
    Role or Organization right below; or, with both cells empty, labelled
    lines below it and the row above it a table row too (only labelled lines
    back to that row's "Duration:")."""
    if not _DURATION_LABEL.match(section[i].strip()):
        return False
    # tables.py writes a row's Role, else its Organization, right after its dates.
    after = section[i + 1].strip() if i + 1 < len(section) else ""
    if _owns_labels(after):
        return True
    if not _ANY_LABEL.match(after):
        return False
    first = max(0, start - 1)  # the row above's "Duration:" line is the job line before this one's context
    j = i - 1
    while (
        j > first and _ANY_LABEL.match(section[j].strip()) and not _DURATION_LABEL.match(section[j].strip())
    ):
        j -= 1
    # The row above came from a table too: its "Duration:" line has its Role
    # or Organization right below (a labelled CV's job has other lines there).
    return (
        j < i - 1 and bool(_DURATION_LABEL.match(section[j].strip())) and _owns_labels(section[j + 1].strip())
    )


def _owns_labels(text: str) -> bool:
    return bool(_TITLE_LABEL.match(text) or _COMPANY_LABEL.match(text))


# A title's or employer's label, its colon, then the value's first letter: "Role: e".
_LABEL_COLON = re.compile(
    r"(?:role|position|designation|job\s*title|title|jawatan|company(?:\s+name)?|employer|organi[sz]ation|"
    r"syarikat)\s*[:：]\s*\w",
    re.I,
)


def _is_label(line: str, upto: int) -> bool:
    """Whether the colon line[:upto] ends at ("Company: a") is a label's ("Company: abc",
    "Project: e-banking"), naming the value after it, not what was done: a
    label that starts the line, or the colon of one naming the title or
    employer anywhere on it ("Contoh Sdn Bhd | Role: engineer"; but in
    "Contoh Sdn Bhd | Role: Engineer (dates): built it" the second colon is
    what was done). Never numbering or an aside: "(1) Mara Labs (2015 -
    2016): built the chat app"."""
    text = NUMBERING.sub("", line.strip())
    piece = NUMBERING.sub("", STRONG_SPLIT.split(line[:upto])[-1].strip())
    return bool(
        _LABEL_COLON.fullmatch(piece)
        or _owns_labels(text)
        or OTHER_LABEL.match(text)
        or _PART_LABEL.match(text)
    )


def _label_off(value: str | None, *labels: re.Pattern[str]) -> str | None:
    """A value read off a labelled dated line without its label ("Company: abc technologies" -> "abc
    technologies", "1. Role: Engineer" -> "Engineer"): one of labels, both if none is given."""
    piece = NUMBERING.sub("", (value or "").strip())
    m = next((m for label in labels or (_COMPANY_LABEL, _TITLE_LABEL) if (m := label.match(piece))), None)
    return (clean(m.group(1)) or None) if m else value


def _names(text: str) -> list[str]:
    """A line's pieces that are not places, labels off: "Kopi Sampel | Kuala Lumpur" -> ["Kopi Sampel"]."""
    pieces = STRONG_SPLIT.split(re.sub(r"\s+(?:at|@)\s+(?![a-z])", " | ", text))
    return [n for p in pieces if (n := without_places(_label_off(p) or ""))]


_EMPTIED = re.compile(r"\(\s*\)")  # the brackets the dates were in
_DESCRIBED = re.compile(r":\s+[a-z]")  # ": architected the app": what was done, not who for


def _from_sides(
    sides: list[list[str]], title: str | None, company: str | None, unknown: list[str]
) -> tuple[str | None, str | None]:
    """The title and company still missing, from the lines on the job's own side of its dates, then
    the other side's; unknown gathers the names that could be either."""
    for side in sides:
        for text in side:
            if title and company:
                break
            t, c, u = from_text(text)
            title, company = title or t, company or c
            unknown += u
        if title and company is None:
            # A name on the job's own side of its dates is its employer before a company the other
            # side names (the next job's): "Sampel Pay" above "Product Manager" and its dates.
            company = next((n for n in (_label_off(u) or u for u in unknown) if n != title), None)
    return title, company


def _job(section: list[str], i: int, start: int, end: int, *, dates_first: bool) -> Job | None:
    dates = find_range(section[i])
    if dates is None:
        return None
    rest = section[i].replace(dates.quote, " ", 1)
    # "Mara Labs, India (2015 - 2016): built the chat app": the job, then what was done in it.
    rest = _EMPTIED.sub(" ", rest)
    if m := next((m for m in _DESCRIBED.finditer(rest) if not _is_label(rest, m.end())), None):
        rest = rest[: m.start()]
    title = company = None
    unknown: list[str] = []
    if columns := by_columns(header_above(section, i), rest):
        # A table's row ("Contoh Sdn Bhd | Accountant | 2019 - 2021"): its own cells, never a neighbour's.
        title, company = clean(columns[0]) or None, clean(columns[1]) or None
        return Job(title=title, company=company, dates=dates, apart=True) if title or company else None
    if not OTHER_LABEL.match(rest.strip()) and headline(clean(rest) or "x"):
        title, company, unknown = from_text(rest)
        # "Company: abc technologies | Jan 2019 - Present": the labelled value, never the label.
        title, company = _label_off(title, _TITLE_LABEL), _label_off(company, _COMPANY_LABEL)
        unknown = [_label_off(u) or u for u in unknown]
    # Labelled lines on the job's own side first ("Duration:" above "Role:" and
    # "Organization:" in a table row): never the neighbouring job's.
    before = section[max(start, i - 4) : i][::-1]  # nearest first
    after = section[i + 1 : min(end, i + 5)]
    # A table row (tables.py) has its role and employer below its "Duration:"
    # line, whatever the rest of the CV does.
    table_row = _table_row(section, i, start)
    below_dates = dates_first or table_row
    near, far = (after, before) if below_dates else (before, after)
    # The dated line's labelled pieces ("Role: Engineer | Remote | dates": "Engineer") first.
    lt, lc = _labelled([NUMBERING.sub("", p.strip()) for p in STRONG_SPLIT.split(rest)] + near)
    # A table row left a cell empty: the neighbouring row never fills it.
    ft, fc = _labelled(far) if not table_row else (None, None)
    lt, lc = lt or ft, lc or fc
    title, company = title or lt, company or lc
    if lt and not (lc or company or below_dates):  # "Position:" under the employer's name, address and phone
        company = block_employer(section, i, start)
    above = _joined(_headlines(section, range(i - 1, start - 1, -1))[::-1])[::-1]  # nearest first
    below = _joined(_headlines(section, range(i + 1, end)))
    # A table row ("Duration:" first) is its own lines below, never the row above.
    own, other = (below, above) if dates_first else (above, below)
    title, company = _from_sides([below] if table_row else [own, other], title, company, unknown)
    # Names without a title or company word fill what is still missing:
    # "ExxonMobil IT | Jan 2025 - Present" under a line with the title.
    for name in (
        _label_off(u) or u for u in unknown
    ):  # "Organization: Indian Navy" is the employer, labelled
        if title is None and name != company:
            title = name
        elif company is None and name != title:
            company = name
    title, company = tidied(title, company, lt, lc)
    if not (title or company) or is_school(title, company):
        return None
    # "Barista — Kopi Sampel", "Tutor at Kumon": the employer set apart (but "Data platform at scale").
    apart = company in _names(rest)
    return Job(title=title, company=company, dates=dates, apart=apart)
