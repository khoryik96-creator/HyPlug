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
from .job_groups import technology, with_employers, without_projects
from .job_parts import EMPLOYMENT, department, held, is_school, kind, scope, tidied
from .layout import BULLET, Line, is_bullet
from .skills import skills
from .table_rows import by_columns, header_above
from .vocab import (
    COMPANY_RE,
    LEGAL_SUFFIX_RE,
    ROLE_RE,
    TABLE_HEADER_RE,
    is_place,
    is_sentence,
    strip_duration,
)


@dataclass(frozen=True)
class Job:
    title: str | None
    company: str | None
    dates: DateRange
    apart: bool = False  # its employer a piece of its own dated line ("Barista — Kopi Sampel"): job_groups
    beside: bool = False  # its employer the line next to its dated line, where this CV puts employers


_COMPANY_LABEL = re.compile(
    r"^(?:company(?:\s+name)?|employer|organi[sz]ation|syarikat)\s*[:：]\s*(.+)$", re.I
)
_TITLE_LABEL = re.compile(r"^(?:role|position|designation|job\s*title|title|jawatan)\s*[:：]\s*(.+)$", re.I)
_OTHER_LABEL = re.compile(
    r"^(?:client|customer|project(?:\s+name)?|duration|period|location|team|reporting\s+to|industry|"
    r"responsibilit\w*|achievements?|key\s+\w+|scope|environment|technolog\w*|tools?)\s*[:：]",
    re.I,
)
_NUMBERING = re.compile(r"^\(?\d{1,2}[.)]\s+")
_DURATION_LABEL = re.compile(r"^(?:duration|period)\s*[:：]", re.I)
_PART_LABEL = re.compile(r"^(?:clients?|customers?|vendors?)\s*[:：]", re.I)  # "Clients: a bank"
_CLIENT = re.compile(
    r"\s*[-–(]?\s*\bclients?\s*[:：][^|]*", re.I
)  # "Coforge client :UOB | DBA" -> employer Coforge
_STRONG_SPLIT = re.compile(r"\s*\|\s*|\s+[-–—]\s+|\s+·\s+|\s*•\s*|\s{3,}")
_SEPARATED = re.compile(f"({_STRONG_SPLIT.pattern})")
_DASHED = re.compile(r"\s[-–—]\s")
_COMMA_SPLIT = re.compile(r",\s+(?=[A-Z0-9(])")
_AT = re.compile(r"\s+(?:at|@)\s+")
_DANGLING = re.compile(r"(?:\b(?:of|and|at|from|in|for|the)|[&,\-–])$", re.I)
_DUTY_START = re.compile(
    r"^(?:responsible|manag(?:e|ed|ing)|assist(?:ed|ing)?|handl(?:e|ed|ing)|prepar(?:e|ed|ing)|develop(?:ed|ing)?|"
    r"led|lead\s+(?:a|the)\b|coordinat(?:e|ed|ing)|ensur(?:e|ed|ing)|perform(?:ed|ing)?|maintain(?:ed|ing)?|"
    r"provid(?:e|ed|ing)|support(?:ed|ing)|implement(?:ed|ing)?|work(?:ed|ing)|key\s+(?:responsibilities|"
    r"achievements)|responsibilit(?:y|ies)|achievements?|duties|reporting\s+to)\b",
    re.IGNORECASE,
)


def trim(text: str) -> str:
    """Strip separators, a sentence's full stop ("consultant." but not "Inc."), and
    brackets only when unbalanced: "(Hons)" stays whole."""
    text = text.strip(" ,;:|-–—·")
    if re.search(r"[a-z]{5,}\.$", text):
        text = text[:-1]
    while text and text[-1] in ")]" and text.count("(") + text.count("[") < text.count(")") + text.count("]"):
        text = text[:-1].strip(" ,;:|-–—·")
    while text and text[0] in "([" and text.count("(") + text.count("[") > text.count(")") + text.count("]"):
        text = text[1:].strip(" ,;:|-–—·")
    return text


_URL = re.compile(r"(?:https?://|www\.)\S+|\S*linkedin\.com\S*|\S+@\S+\.\w+", re.IGNORECASE)


def _clean(text: str) -> str:
    text = _NUMBERING.sub("", BULLET.sub("", _URL.sub(" ", text)))
    text = re.sub(r"\(\s*\)", " ", strip_duration(text))
    return trim(re.sub(r"\s+", " ", text))


# A lowercase start with an ordinary joining word later: the rest of a sentence
# ("exceptional SLA with partners"), not a brand written in lowercase ("foodpanda Malaysia").
_CONTINUATION = re.compile(r"[a-z]{4,}\s.*\b(?:with|and|of|to|the|for|in|on|by|across|from|while)\b")


def headline(text: str) -> bool:
    """A short line that can hold a title or a company: not a bullet, a sentence or a duty."""
    words = text.split()
    return (
        bool(text)
        and not is_bullet(text)
        and len(words) <= 14
        and len(text) <= 140
        and not re.search(r"[a-z]{4,}\.$", text)  # ends like a sentence (but "Sdn. Bhd." is fine)
        # the rest of a sentence ("exceptional SLA with partners"), not a lowercase title ("head of finance")
        and not (_CONTINUATION.match(text) and not ROLE_RE.search(text))
        and not _DUTY_START.match(text)
        and not _OTHER_LABEL.match(text)
        and not TABLE_HEADER_RE.match(text)  # a table's header row: "Organization Role Duration"
        and not is_sentence(text)
    )


def _without_places(segment: str) -> str:
    """ "CIMB Bank, Kuala Lumpur" -> "CIMB Bank"."""
    parts = _COMMA_SPLIT.split(segment)
    kept = [p for p in parts if not is_place(_clean(p))]
    return _clean(", ".join(kept)) if kept else ""


Found = tuple[str | None, str | None, list[str]]


def from_text(text: str) -> Found:
    """Title, company, and names that could be either, from one line (or a
    line joined with its continuation)."""
    text = _CLIENT.sub(" ", text)
    if (m := list(_AT.finditer(text))) and kind(_clean(text[: m[-1].start()])) != "skip":
        head = _clean(text[: m[-1].start()])
        employer = _without_places(
            _STRONG_SPLIT.split(text[m[-1].end() :])[0]
        )  # "Acme · Bangalore" -> "Acme"
        return head or None, employer or None, []
    pieces = _pieces(text)
    segments = [x for x in (_without_places(seg) for seg in pieces) if len(x) >= 2]
    # A name with its place after a comma ("Mara Innovation Labs, India"): an employer.
    placed = {_without_places(seg) for seg in pieces if "," in seg and _without_places(seg) != _clean(seg)}
    if len(segments) == 1 and kind(segments[0]) == "":  # one segment, maybe "Title, Company"
        segments = [x for x in (_clean(p) for p in _COMMA_SPLIT.split(segments[0])) if len(x) >= 2]
    if len(segments) > 1 and kind(segments[0]) == "title" and all(scope(seg) for seg in segments[1:]):
        # "Product Management Lead — Payment, Cards, Digital Product": what the role
        # covers, not an employer (that is on its own line).
        return _clean(text), None, []
    title, company, unknown = _assign(segments)
    if company is None and (
        named := next((u for u in unknown if u in placed and not ROLE_RE.search(u)), None)
    ):
        company, unknown = named, [u for u in unknown if u != named]
    if company and title:
        title = _whole_title(text, title, company)
    elif not company and title and _DASHED.search(text):
        # "IT Engineer - Storage and Backup DevOps Engineer", "Senior Manager - Operations":
        # dashes inside one title (a department is no employer), its places no part of it.
        whole = _unplaced(text)
        if (
            kind(segments[0]) == "title"
            and all(kind(seg) == "title" or department(seg) for seg in segments[1:])
            and kind(whole) == "title"
            and headline(whole)
        ):
            title, unknown = whole, []
    return title, company, unknown


def _unplaced(text: str) -> str:
    """A dashed title, its places off ("Executive - Finance | Kuala Lumpur"); "" if split by "|" too."""
    parts = _SEPARATED.split(text)
    named = [k for k in range(0, len(parts), 2) if (p := _clean(parts[k])) and not is_place(p)]
    if not named or any(sep.strip() not in ("-", "–", "—") for sep in parts[named[0] + 1 : named[-1] : 2]):
        return ""
    kept = _COMMA_SPLIT.split("".join(parts[named[0] : named[-1] + 1]))
    while len(kept) > 1 and is_place(_clean(kept[-1])):  # never one inside: "Contoh, KL, Executive - IT"
        kept.pop()
    return _clean(", ".join(kept))


def _pieces(text: str) -> list[str]:
    """text split at its separators, a department kept with the title before it across a
    dash: "Senior Manager - Operations | Grab" -> ["Senior Manager - Operations", "Grab"]."""
    parts = _SEPARATED.split(text)
    out = parts[:1]
    for sep, piece in zip(parts[1::2], parts[2::2], strict=True):
        seg = _clean(piece)
        if (
            sep.strip() in ("-", "–", "—")
            and department(seg)
            and kind(seg) != "company"
            and kind(_clean(out[-1])) == "title"
        ):
            out[-1] += sep + piece
        else:
            out.append(piece)
    return out


def _assign(segments: list[str]) -> Found:
    title = company = None
    unknown: list[str] = []
    mixed: list[str] = []
    for seg in segments:
        k = kind(seg)
        if "," in seg and COMPANY_RE.search(seg) and ROLE_RE.search(seg):
            mixed.append(seg)
        # The employer: the first company, or a later one with a legal name ("Contoh Sdn Bhd").
        if k == "company" and (
            company is None or (LEGAL_SUFFIX_RE.search(seg) and not LEGAL_SUFFIX_RE.search(company))
        ):
            company = seg
        elif k == "title" and title is None:
            title = seg
        elif k == "":
            unknown.append(seg)
    for seg in mixed:  # "Integration Stream Lead, City Savings Bank", when nothing better was found
        parts = [_clean(p) for p in _COMMA_SPLIT.split(seg)]
        kinds = [kind(p) for p in parts]
        if company is None and "title" in kinds and "company" in kinds:
            title, company = parts[kinds.index("title")], parts[kinds.index("company")]
    return title, company, unknown


def _whole_title(text: str, title: str, company: str) -> str:
    """The whole rest of the line is the title when it reads as one:
    "Dell Technologies - Senior Advisor - Database Administrator"."""
    rest = text.replace(company, " ", 1)
    for seg in _STRONG_SPLIT.split(rest):
        if seg.strip() and is_place(_clean(seg)):
            rest = rest.replace(seg, " ", 1)
    rest = _clean(rest)
    whole = (
        title in rest
        and "|" not in rest
        and rest.count(",") <= title.count(",")
        and kind(rest) == "title"
        and headline(rest)
    )
    return rest if whole else title


def _labelled(window: list[str]) -> tuple[str | None, str | None]:
    title = company = None
    for text in window:
        if (m := _COMPANY_LABEL.match(text)) and not company:
            company = _clean(m.group(1)) or None
        elif (m := _TITLE_LABEL.match(text)) and not title:
            title = _clean(m.group(1)) or None
    return title, company


def _joined(texts: list[str]) -> list[str]:
    """Join wrapped lines: "Senior Advisor at Dell" + "Technologies", "University of" + "Malaya"."""
    out: list[str] = []
    for t in texts:
        if out and (_DANGLING.search(out[-1]) or (_AT.search(out[-1]) and len(t.split()) <= 2)):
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
    tagged = _unwrap_dates([(x.text, x.section) for x in lines if not x.heading and x.section != "education"])
    anchors = [
        i for i, (t, sec) in enumerate(tagged) if find_range(t) and (sec == "experience" or _clear_job(t))
    ]
    if not any(tagged[i][1] == "experience" for i in anchors):  # no dated work-history section
        tagged = [(t, sec) for t, sec in tagged if sec in ("", "other")]
        anchors = [i for i, (t, _) in enumerate(tagged) if find_range(t)]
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
    listed = frozenset(value.lower() for value, _ in skills(lines))  # "ChatBuddy | Hasura": a skill
    return without_projects(with_employers(jobs), listed)[:30]


def _headlines(section: list[str], indexes: range) -> list[str]:
    """Consecutive short lines from the job line outwards, at most three."""
    out: list[str] = []
    for j in indexes:
        text = section[j]
        if not headline(text):
            # "Head of Sales - Lead and develop the key account team": the title before the duty.
            first = _STRONG_SPLIT.split(text)[0]
            if first == text or not headline(first) or kind(_clean(first)) != "title":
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


def _is_label(line: str, upto: int) -> bool:
    """Whether the colon line[:upto] ends at ("Company: a") is a label's ("Company: abc",
    "Project: e-banking"), naming the value after it, not what was done: a
    label that starts the line, or one naming the title or employer anywhere
    on it ("Contoh Sdn Bhd | Role: engineer"). Never numbering or an aside:
    "(1) Mara Labs (2015 - 2016): built the chat app"."""
    text = _NUMBERING.sub("", line.strip())
    piece = _NUMBERING.sub("", _STRONG_SPLIT.split(line[:upto])[-1].strip())
    return (
        _owns_labels(piece) or _owns_labels(text) or bool(_OTHER_LABEL.match(text) or _PART_LABEL.match(text))
    )


_PIECES = re.compile(r"\s*\|\s*|\s+·\s+|\s*•\s*|\s{3,}")  # not at dashes: "Role: Senior Manager - Operations"


def _unlabelled(text: str) -> tuple[str | None, str | None, str, tuple[str, str] | None, str | None]:
    """The title and employer labelled on a dated line ("Company: abc technologies, Kuala Lumpur",
    "Position: Engineer at Contoh Sdn Bhd"), the rest of the line, a labelled title's own split ("Senior
    Engineer - Contoh Apps": if no line names the employer) and an employer's ("Contoh - Engineer")."""
    title = company = named = by = None
    cut: tuple[str, str] | None = None
    for piece in _PIECES.split(text):
        label = _NUMBERING.sub("", piece.strip())
        if not _owns_labels(label):
            continue
        text = text.replace(piece, " ", 1)
        if (m := _COMPANY_LABEL.match(label)) and not company:
            t, c, u = from_text(m.group(1))
            company, by = (c or u[0], t) if t and (c or u) else (_placeless(m.group(1)) or None, by)
        elif (m := _TITLE_LABEL.match(label)) and not title:  # never "(dates): what was done" after it
            v = m.group(1)[: d.start()] if (d := _DESCRIBED.search(m.group(1))) else m.group(1)
            t, c, u = from_text(v)
            title, named = (t, c) if t and c else (_unplaced(v) or _clean(v) or None, named)
            cut = (t, u[0]) if t and u and not c else cut
    return title, company or named, text, cut, by


def _placeless(text: str) -> str:
    """ "Contoh Sdn Bhd, Kuala Lumpur", "Contoh Sdn Bhd - Kuala Lumpur" -> "Contoh Sdn Bhd"."""
    text = _clean(text)
    while (m := list(_STRONG_SPLIT.finditer(text))) and is_place(_clean(text[m[-1].end() :])):
        text = _clean(text[: m[-1].start()])
    return _without_places(text) or text


def _names(text: str) -> list[str]:
    """A line's pieces that are not places, labels off: "Kopi Sampel | Kuala Lumpur" -> ["Kopi Sampel"]."""
    pieces = _STRONG_SPLIT.split(re.sub(r"\s+(?:at|@)\s+(?![a-z])", " | ", text))
    return [n for p in pieces if (n := _without_places(_COMPANY_LABEL.sub(r"\1", p.strip())))]


_EMPTIED = re.compile(r"\(\s*\)")  # the brackets the dates were in
_DESCRIBED = re.compile(r":\s+[a-z]")  # ": architected the app": what was done, not who for


def _job(section: list[str], i: int, start: int, end: int, *, dates_first: bool) -> Job | None:
    dates = find_range(section[i])
    if dates is None:
        return None
    rest = section[i].replace(dates.quote, " ", 1)
    # "Mara Labs, India (2015 - 2016): built the chat app": the job, then what was done in it.
    rest = _EMPTIED.sub(" ", rest)
    if (m := _DESCRIBED.search(rest)) and not _is_label(rest, m.end()):
        rest = rest[: m.start()]
    title = company = None
    unknown: list[str] = []
    if columns := by_columns(header_above(section, i), rest):
        # A table's row ("Contoh Sdn Bhd | Accountant | 2019 - 2021"): its own cells, never a neighbour's.
        title, company = _clean(columns[0]) or None, _clean(columns[1]) or None
        return Job(title=title, company=company, dates=dates, apart=True) if title or company else None
    # "Company: abc technologies | Jan 2019 - Present": the labelled value, never the label.
    own_t, own_c, unlabelled, cut, by = _unlabelled(rest)
    if not _OTHER_LABEL.match(unlabelled.strip()) and headline(_clean(unlabelled) or "x"):
        title, company, unknown = from_text(unlabelled)
    title, company = own_t or title, own_c or company
    # Labelled lines on the job's own side first ("Duration:" above "Role:" and
    # "Organization:" in a table row): never the neighbouring job's.
    before = section[max(start, i - 4) : i][::-1]  # nearest first
    after = section[i + 1 : min(end, i + 5)]
    # A table row (tables.py) has its role and employer below its "Duration:"
    # line, whatever the rest of the CV does.
    table_row = _table_row(section, i, start)
    below_dates = dates_first or table_row
    near, far = (after, before) if below_dates else (before, after)
    lt, lc = _labelled([section[i], *near])
    # A table row left a cell empty: the neighbouring row never fills it.
    ft, fc = _labelled(far) if not table_row else (None, None)
    lt, lc = own_t or lt or ft, own_c or lc or fc
    title, company = title or lt, company or lc
    above = _joined(_headlines(section, range(i - 1, start - 1, -1))[::-1])[::-1]  # nearest first
    below = _joined(_headlines(section, range(i + 1, end)))
    # A table row ("Duration:" first) is its own lines below, never the row above.
    candidates = below if table_row else ([*below, *above] if dates_first else [*above, *below])
    for text in candidates:
        if title and company:
            break
        t, c, u = from_text(text)
        title, company = title or t, company or c
        unknown += u
    title = title or by  # "Company: Contoh - Software Engineer" and no line naming the title
    # Names without a title or company word fill what is still missing:
    # "ExxonMobil IT | Jan 2025 - Present" under a line with the title.
    for name in unknown:
        if title is None and name != company:
            title = name
        elif company is None and name != title:
            company = name
    if cut and company is None and not (held(cut[1]) or technology(cut[1])):  # never "- Contract", "- iOS"
        title, company = cut
    title, company = tidied(title, company, lt, lc)
    if not (title or company) or is_school(title, company):
        return None
    # "Barista — Kopi Sampel", "Tutor at Kumon": the employer set apart (but "Data platform at scale"), not
    # a list: two technologies after the name ("ChatBuddy | Flutter | Firebase"), or over three names.
    names = _names(rest)
    many = len([n for n in names if not EMPLOYMENT.fullmatch(n)]) > 3
    apart = company in names and not (many or sum(map(technology, names[1:])) >= 2)
    # "Part-time Barista | 06/2020 - 12/2021" over "Kopi Sampel": alone on the line next to the dates.
    side = (below if below_dates else above)[:1]
    beside = bool(side) and _names(side[0]) == [company]
    return Job(title=title, company=company, dates=dates, apart=apart, beside=beside)
