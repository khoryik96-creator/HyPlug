"""Bola searches and shortlists (1.250.0): "find data engineers with Snowflake"
or "shortlist finance controllers into my Q1 Finance folder" is turned into a
search of the recruiter's own candidates, the advanced search's boolean and
place, written as an offer line after the answer; "add Arif Rahman to that
folder too" into an offer to put that candidate in a folder.

Nothing runs here or in Go: HyPlug runs the search as the recruiter (the
Candidates page's own search, so only those they may see are found), shows
who it found under the answer and offers Save to folder, which only their
press does (the folders module's endpoints). There is no export, download or
file: a folder stays inside HyPlug."""

from __future__ import annotations

import re

from ..contracts import AssistantActionKind, AssistantProposal, AssistantSearch

MAX_BOOLEAN = 1000  # the advanced search's limits
MAX_PLACE = 100
MAX_FOLDER = 100  # a folder's name

OFFERS = """When the recruiter asks you to find, search for, look for or shortlist people by what they are
(a job title, skills, tools, a qualification, a place) rather than for one of their open jobs, offer a
search of HyPlug's own candidates: write one line after your answer, exactly like one of these:
DO search | ("data engineer" OR "data engineering") AND snowflake | | Data engineers - Snowflake |
DO search | "SAP FICO" AND (consultant OR analyst) | Penang | SAP FICO consultants - Penang |
DO search | "finance controller" OR "financial controller" | | Finance controllers | Q1 Finance
Its parts: a boolean search of their CVs and profiles (AND, OR, NOT, parentheses, "exact phrases", word* for
any ending) with the titles said (and the usual other names a recruiter accepts for them) and the skills and
tools said, never a requirement that was not said; the city or state when one was said, else empty; a short
name for a new folder of them; the folder they named to put them in ("my Q1 Finance folder" is Q1 Finance),
else empty. HyPlug's search has no filter for years of experience: leave years out and say so in a few
words. HyPlug runs the search as the recruiter and shows who it found under your answer, with a Save to
folder button: so say in one short sentence what you searched for, and never name, count or list the
candidates yourself, nor say that anyone was saved.
When they ask to put a candidate in a folder ("add Arif Rahman to that folder too"), offer it for that
candidate by their label, with the folder they named, or for "that folder" the one the earlier messages say
was saved to (empty when you cannot tell):
DO folder | Candidate 3 | Data engineers - Snowflake"""

LABEL = re.compile(r"^Candidate \d{1,3}$")
FENCE = re.compile(r"[`]+")


def clean_boolean(text: str) -> str:
    """The boolean as the advanced search takes it: on one line, without code
    marks; with unbalanced parentheses or quotes (which the search refuses),
    its words alone (each must then appear)."""
    s = " ".join(FENCE.sub("", text).split())
    if not balanced(s):
        s = " ".join(re.sub(r'[()"]', " ", s).split())
    s = s[:MAX_BOOLEAN].strip()
    return s if balanced(s) else " ".join(re.sub(r'[()"]', " ", s).split())


def balanced(s: str) -> bool:
    """Whether every parenthesis closes (outside quotes) and every quote does."""
    depth, quoted = 0, False
    for c in s:
        if c == '"':
            quoted = not quoted
        elif not quoted and c == "(":
            depth += 1
        elif not quoted and c == ")":
            depth -= 1
            if depth < 0:
                return False
    return depth == 0 and not quoted


def search_offer(parts: list[str]) -> AssistantProposal | None:
    """DO search | boolean | place or empty | a new folder's name | the folder named or empty."""
    boolean = clean_boolean(parts[0]) if parts else ""
    place = " ".join(parts[1].split())[:MAX_PLACE].strip() if len(parts) > 1 else ""
    if not boolean and not place:
        return None
    name = " ".join(parts[2].split())[:MAX_FOLDER].strip() if len(parts) > 2 else ""
    folder = " ".join(parts[3].split())[:MAX_FOLDER].strip() if len(parts) > 3 else ""
    return AssistantProposal(
        kind=AssistantActionKind.search,
        label="",
        text=name,
        search=AssistantSearch(boolean=boolean or None, location=place or None),
        folder=folder or None,
    )


def folder_offer(parts: list[str]) -> AssistantProposal | None:
    """DO folder | Candidate n | the folder named, or empty for the chat's last."""
    if not parts or not LABEL.match(parts[0]):
        return None
    folder = " ".join(" | ".join(parts[1:]).split())[:MAX_FOLDER].strip()
    return AssistantProposal(kind=AssistantActionKind.folder, label=parts[0], text="", folder=folder or None)
