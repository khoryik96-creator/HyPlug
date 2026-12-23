"""Bola searches and shortlists (1.250.0): "find data engineers with Snowflake"
or "shortlist finance controllers into my Q1 Finance folder" is turned into a
search of the recruiter's own candidates, the advanced search's boolean and
place, and the role it is for (1.254.8: HyPlug ranks those found for it, as a
job's possible candidates), written as an offer line after the answer; "add
Arif Rahman to that folder too" into an offer to put that candidate in a
folder.

Nothing runs here or in Go: HyPlug runs the search as the recruiter (the
Candidates page's own search, so only those they may see are found), shows
who it found under the answer and offers Save to folder, which only their
press does (the folders module's endpoints). There is no export, download or
file: a folder stays inside HyPlug."""

from __future__ import annotations

import re

from ..contracts import AssistantActionKind, AssistantProposal, AssistantSearch
from . import bola_boolean

MAX_BOOLEAN = 1000  # the advanced search's limits
MAX_PLACE = 100
MAX_FOLDER = 100  # a folder's name
MAX_ROLE = 100  # a job title, or two ("accountant or finance manager")

OFFERS = """When the recruiter asks you to find, search for, look for or shortlist people by what they are
(a job title, skills, tools, a qualification, a place) rather than for one of their open jobs, offer a
search of HyPlug's own candidates: write one line after your answer, exactly like one of these:
DO search | ("data engineer" OR "data engineering") AND dbt | | Data engineers - dbt | | data engineer
DO search | "SAP FICO" AND (consultant OR analyst) | Penang | SAP FICO - Penang | | SAP FICO consultant
DO search | "head of finance" OR "finance director" | | Heads of finance | Q1 Finance | Head of Finance
DO search | accountant OR "finance manager" | | Accountants and managers | | accountant or finance manager
DO search | snowflake AND dbt | | Snowflake and dbt | |
Its parts: a boolean search of their CVs and profiles (AND, OR, NOT, parentheses, "exact phrases", word* for
any ending) with the titles said (and the usual other names a recruiter accepts for them, at the same level)
and the skills and tools said, never a requirement that was not said; the city or state when one was said,
else empty; a short name for a new folder of them; the folder they named to put them in ("my Q1 Finance
folder" is Q1 Finance), else empty; the role they are wanted for, as a job title in the singular, written in
full (a BA is a business analyst, an HR exec an HR executive), with the level when one was said ("senior
business analyst", "Head of Finance"), two of them joined by or when two jobs were asked for, and empty when
no job title was said ("people who know Snowflake"). HyPlug puts those who hold that role
now first and those far more senior or junior apart, so write the role as it was asked for, never a higher or
lower one. HyPlug's search has no filter for years of experience: leave years out and say so in a few words.
HyPlug runs the search as the recruiter and shows who it found under your answer, with a Save to folder
button: so say in one short sentence what you searched for, and never name, count or list the
candidates yourself, nor say that anyone was saved.
When they ask to put a candidate in a folder ("add Arif Rahman to that folder too"), offer it for that
candidate by their label, with the folder they named, or for "that folder" the one the earlier messages say
was saved to (empty when you cannot tell):
DO folder | Candidate 3 | Data engineers - Snowflake"""

LABEL = re.compile(r"^Candidate \d{1,3}$")


def clean_boolean(text: str) -> str:
    """The boolean as the advanced search takes it (bola_boolean): never one it refuses."""
    return bola_boolean.clean(text)


NO_ROLE = re.compile(r"^(?:none|no role|not said|empty|n/?a|any|-+)\.?$", re.IGNORECASE)


def clean_role(text: str) -> str:
    """The role a search is for, one job title or more joined by or; "" for none ("none", "-")."""
    role = " ".join(text.replace('"', " ").split())[:MAX_ROLE].strip()
    return "" if NO_ROLE.match(role) else role


def search_offer(parts: list[str]) -> AssistantProposal | None:
    """DO search | boolean | place or empty | a new folder's name | folder named or empty | role or empty."""
    boolean = clean_boolean(parts[0]) if parts else ""
    place = " ".join(parts[1].split())[:MAX_PLACE].strip() if len(parts) > 1 else ""
    if not boolean and not place:
        return None
    name = " ".join(parts[2].split())[:MAX_FOLDER].strip() if len(parts) > 2 else ""
    folder = " ".join(parts[3].split())[:MAX_FOLDER].strip() if len(parts) > 3 else ""
    role = clean_role(parts[4]) if len(parts) > 4 else ""  # left out: HyPlug reads it from the boolean
    return AssistantProposal(
        kind=AssistantActionKind.search,
        label="",
        text=name,
        search=AssistantSearch(boolean=boolean or None, location=place or None, role=role or None),
        folder=folder or None,
    )


def folder_offer(parts: list[str]) -> AssistantProposal | None:
    """DO folder | Candidate n | the folder named, or empty for the chat's last."""
    if not parts or not LABEL.match(parts[0]):
        return None
    folder = " ".join(" | ".join(parts[1:]).split())[:MAX_FOLDER].strip()
    return AssistantProposal(kind=AssistantActionKind.folder, label=parts[0], text="", folder=folder or None)
