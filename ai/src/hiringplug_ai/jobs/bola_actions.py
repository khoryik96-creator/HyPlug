"""What Bola offers to do for a candidate (1.232.0): add a note, a reminder or
a move to a stage; and for the recruiter alone, a reminder about anything
(1.234.0: "remind me on Thursday to talk about the Q1 plan"). Either reminder
keeps the time of day when one was said (1.253.11), and HyPlug puts it on the
recruiter's calendar too. The AI writes
each offer as a line of its own after its answer; they are taken out of the
answer and handed to Go, which keeps those for the answer's own candidates
(and the recruiter's own reminders). Nothing is done here or in Go: HyPlug
shows each offer as a button, and only the recruiter's press does it (through
the notes, tasks, calendar and pipeline endpoints, as them)."""

from __future__ import annotations

import datetime as dt
import re

from ..contracts import AssistantActionKind, AssistantProposal, AssistantSection
from . import bola_search

MAX_OFFERS = 3
# The first section of HyPlug's own chat (Go's assistant.DeskTitle): it gives
# today's date, which a reminder's day is worked out from. A question beside a
# page in the companion comes without it, so Bola offers nothing there.
DESK_TITLE = "The recruiter's HyPlug: their Today list"
LABEL = re.compile(r"^Candidate \d{1,3}$")
LINE = re.compile(
    r"^\s*[-*]?\s*DO\s+(note|remind[\s_]+me|remind|move|search|folder)\s*\|(.*)$", re.IGNORECASE
)
# An offer line of any other kind ("DO export | all | csv"): never shown, never offered (1.241.0).
UNKNOWN = re.compile(r"^\s*[-*]?\s*DO\s+[a-z][a-z_ ]*\|", re.IGNORECASE)
CLOCK = re.compile(r"^([01]?[0-9]|2[0-3])[:.h]([0-5][0-9])h?$", re.IGNORECASE)
TWELVE = re.compile(r"^(1[0-2]|0?[1-9])(?:[:.]([0-5][0-9]))?\s*([ap])\.?\s*m\.?$", re.IGNORECASE)
# What a time of day looks like, read or not ("3pm", "15:00", "25:00"): never the reminder's words.
TIMEISH = re.compile(r"^\d{1,2}(?:[:.h]\d{1,2})?\s*(?:h|[ap]\.?\s*m\.?)?$", re.IGNORECASE)

OFFERS = (
    """When the recruiter asks you to note something about a candidate, to remind them about one, or to
move one to a stage (or that is plainly the next step they want), you may offer to do it. After your
answer, write one line per offer, at most 3, exactly like these:
DO note | Candidate 2 | the note, as it would read in their record
DO remind | Candidate 2 | 2026-12-24 | 15:00 | what to do that day
DO move | Candidate 2 | Interview | Finance Manager
When they ask to be reminded of something that is about no candidate (a call, a meeting, a topic to
talk about), or for a placeholder on their calendar, offer one line like this:
DO remind me | 2026-12-24 | 15:00 | Talk to the team about the Q1 plan
In either reminder give the time of day (24-hour) only when they said one, else leave it empty:
DO remind | Candidate 2 | 2026-12-24 | | what to do that day
HyPlug puts every reminder on their calendar too, so one line is enough: never offer that apart.
For a reminder give the day as year-month-day, worked out from today's date and its weekday: "in 3
days" is three days after today, "on Thursday" the coming Thursday, "next week" its Monday unless they
name a day, "Friday next week" the Friday of next week. For a move give the stage
as their job names it, then the job's title (leave it empty when they are on one job only); never a
move to Offer or Placed, which take the offer's terms or the placement report on their page. HyPlug
shows each offer as a button and does nothing until the recruiter presses it: so never say it is
done, say you can do it. Offer a note, a candidate's reminder or a move only for candidates you call
by their label (a remind me line names no one), and only what the recruiter asked for. There is no
export, download or file offer: never write one.
"""
    + bola_search.OFFERS
)  # 1.250.0: a search of their candidates, and a folder


def offered(sections: list[AssistantSection]) -> bool:
    """Whether Bola may offer actions: in HyPlug's own chat, its desk (with
    today's date) beside the question."""
    return any(s.title == DESK_TITLE for s in sections)


def split(answer: str) -> tuple[str, list[AssistantProposal]]:
    """The answer without its offer lines, and the offers they make (those
    well formed, at most MAX_OFFERS). An answer of offers alone says so."""
    kept: list[str] = []
    offers: list[AssistantProposal] = []
    for line in answer.splitlines():
        m = LINE.match(line)
        if m is None:
            if not UNKNOWN.match(line):
                kept.append(line)
            continue
        offer = _offer(m.group(1).lower(), [p.strip() for p in m.group(2).split("|")])
        if offer is not None and len(offers) < MAX_OFFERS:
            offers.append(offer)
    text = "\n".join(kept).strip()
    if not text and offers:
        text = "I can do this for you:"
    return text, offers


def _offer(kind: str, parts: list[str]) -> AssistantProposal | None:
    if kind == "search":
        return bola_search.search_offer(parts)
    if kind == "folder":
        return bola_search.folder_offer(parts)
    if kind.startswith("remind") and kind != "remind":
        return _remind_me(parts)
    if kind == "remind" and parts and not LABEL.match(parts[0]) and _day(parts[0]) is not None:
        return _remind_me(parts)  # "DO remind | 2026-12-24 | …": a remind me without its "me"
    if not parts or not LABEL.match(parts[0]):
        return None
    read = {"note": _note, "remind": _remind, "move": _move}[kind]
    return read(parts[0], parts[1:])


def _note(label: str, rest: list[str]) -> AssistantProposal | None:
    text = " | ".join(rest).strip()[:2000]
    return AssistantProposal(kind=AssistantActionKind.note, label=label, text=text) if text else None


def _remind(label: str, rest: list[str]) -> AssistantProposal | None:
    """DO remind | Candidate n | day | time or empty | what (or, as before 1.253.11, without the time)."""
    due, at, text = _when(rest)
    if due is None or not text:
        return None
    return AssistantProposal(kind=AssistantActionKind.remind, label=label, text=text[:2000], due=due, at=at)


def _remind_me(parts: list[str]) -> AssistantProposal | None:
    """DO remind me | day | time or empty | what: the recruiter's own reminder."""
    due, at, text = _when(parts)
    if due is None or not text:
        return None
    return AssistantProposal(kind=AssistantActionKind.remind_me, label="", text=text[:200], due=due, at=at)


def _when(parts: list[str]) -> tuple[dt.date | None, str | None, str]:
    """A reminder's day, its time ("15:00"; None: the whole day) and its words,
    from "day | time or empty | words" or "day | words"."""
    due = _day(parts[0]) if parts else None
    rest = parts[1:]
    at = None
    if rest and (not rest[0] or TIMEISH.match(rest[0])):
        at = _clock(rest[0])  # None: no time said, or one it cannot read (then the whole day)
        rest = rest[1:]
    return due, at, " | ".join(rest).strip()


def _day(s: str) -> dt.date | None:
    try:
        return dt.date.fromisoformat(s)
    except ValueError:
        return None


def _clock(s: str) -> str | None:
    """A time of day as "15:00": from 24-hour ("15:00", "9.30") or 12-hour ("3pm", "3:30 p.m.")."""
    if m := CLOCK.match(s):
        return f"{int(m.group(1)):02d}:{m.group(2)}"
    if m := TWELVE.match(s):
        hour = int(m.group(1)) % 12 + (12 if m.group(3).lower() == "p" else 0)
        return f"{hour:02d}:{m.group(2) or '00'}"
    return None


def _move(label: str, rest: list[str]) -> AssistantProposal | None:
    stage = rest[0][:80] if rest else ""
    job = rest[1][:200] if len(rest) > 1 and rest[1] else None
    if not stage:
        return None
    return AssistantProposal(kind=AssistantActionKind.move, label=label, text="", stage=stage, job=job)
