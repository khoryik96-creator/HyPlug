"""What Bola offers to do for a candidate (1.232.0): add a note, a reminder or
a move to a stage. The AI writes each offer as a line of its own after its
answer; they are taken out of the answer and handed to Go, which keeps those
for the answer's own candidates. Nothing is done here or in Go: HyPlug shows
each offer as a button, and only the recruiter's press does it (through the
notes and pipeline endpoints, as them)."""

from __future__ import annotations

import datetime as dt
import re

from ..contracts import AssistantActionKind, AssistantProposal, AssistantSection

MAX_OFFERS = 3
# The first section of HyPlug's own chat (Go's assistant.DeskTitle): it gives
# today's date, which a reminder's day is worked out from. A question beside a
# page in the companion comes without it, so Bola offers nothing there.
DESK_TITLE = "The recruiter's HyPlug: their Today list"
LABEL = re.compile(r"^Candidate \d{1,3}$")
LINE = re.compile(r"^\s*[-*]?\s*DO\s+(note|remind|move)\s*\|(.*)$", re.IGNORECASE)

OFFERS = """When the recruiter asks you to note something about a candidate, to remind them about one, or to
move one to a stage (or that is plainly the next step they want), you may offer to do it. After your
answer, write one line per offer, at most 3, exactly like these:
DO note | Candidate 2 | the note, as it would read in their record
DO remind | Candidate 2 | 2026-12-24 | what to do that day
DO move | Candidate 2 | Interview | Finance Manager
For a reminder give the day as year-month-day, worked out from today's date. For a move give the stage
as their job names it, then the job's title (leave it empty when they are on one job only); never a
move to Offer or Placed, which take the offer's terms or the placement report on their page. HyPlug
shows each offer as a button and does nothing until the recruiter presses it: so never say it is
done, say you can do it. Offer only for candidates you call by their label, and only what the
recruiter asked for."""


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
    if not parts or not LABEL.match(parts[0]):
        return None
    read = {"note": _note, "remind": _remind, "move": _move}[kind]
    return read(parts[0], parts[1:])


def _note(label: str, rest: list[str]) -> AssistantProposal | None:
    text = " | ".join(rest).strip()[:2000]
    return AssistantProposal(kind=AssistantActionKind.note, label=label, text=text) if text else None


def _remind(label: str, rest: list[str]) -> AssistantProposal | None:
    try:
        due = dt.date.fromisoformat(rest[0]) if rest else None
    except ValueError:
        due = None
    text = " | ".join(rest[1:]).strip()[:2000]
    if due is None or not text:
        return None
    return AssistantProposal(kind=AssistantActionKind.remind, label=label, text=text, due=due)


def _move(label: str, rest: list[str]) -> AssistantProposal | None:
    stage = rest[0][:80] if rest else ""
    job = rest[1][:200] if len(rest) > 1 and rest[1] else None
    if not stage:
        return None
    return AssistantProposal(kind=AssistantActionKind.move, label=label, text="", stage=stage, job=job)
