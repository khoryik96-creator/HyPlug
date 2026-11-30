"""talent.write_search: say who you want, and the AI writes the search.

From what a recruiter said or typed about the candidate they want, the AI
writes a search of the company's candidates: a boolean (AND, OR, NOT, ( ),
"phrases", word*) and the advanced search's filters, choosing from the
company's own lists only. Amounts of money were taken out before it came here
(the API reads a salary cap itself); the API keeps the answer to the search's
values and the lists, so whatever the AI writes, nothing else gets in."""

from __future__ import annotations

import json
import logging
import re
from typing import TYPE_CHECKING, Any

from ..contracts import JobKind, TalentSearchWrittenJob, TalentWriteSearchJob, TalentWrittenFilters
from ..providers import ProviderError
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py

SYSTEM = (
    "You turn what a recruiter said about the candidate they want into a search of their recruitment "
    "system's own candidates. Write:\n"
    '- "boolean": a search of the candidates\' CVs and profiles, with AND, OR, NOT, parentheses, '
    '"exact phrases" and word* (any ending). Put in the job titles said (with the usual other names the '
    "recruiter would accept), and the skills, tools, qualifications and industries said; NOT for what they "
    "want left "
    "out. Keep it short and correct; never add a requirement that was not said.\n"
    '- "filters", only for what was said:\n'
    "  availability: any of looking (looking for a move), passive (open to the right offer), not_looking, "
    "placed.\n"
    "  workAuthorization: any of local, pr (permanent resident), expat (holds a pass), needs_pass.\n"
    "  nationality, residence: two-letter country codes (Malaysian: MY, Singaporean: SG).\n"
    "  location: one city or state where they are, as said; for several places leave it out and put them in "
    "the boolean.\n"
    "  noticeMaxDays: the longest notice period said, in days (a month is 30).\n"
    "  updatedWithinDays: only when they said how recently the profile was updated.\n"
    "  specialization, skills, certifications, industry: only values from the lists given, spelled as "
    'listed; anything else said goes in the boolean. skillsMatch: "any" when any one of the skills will do, '
    "else "
    '"all".\n'
    "Amounts of money were taken out of what was said: never write a salary.\n"
    'Answer with JSON only: {"boolean": "...", "filters": {...}}.'
)


def prompt(payload: TalentWriteSearchJob) -> str:
    lines = ["Said:", payload.said, "", "Lists:"]
    o = payload.options
    for name, values in (
        ("specialization", o.specialization),
        ("skills", o.skills),
        ("certifications", o.certifications),
        ("industry", o.industry),
    ):
        listed = "; ".join(v.root for v in values or []) or "(none)"
        lines.append(f"{name}: {listed}")
    return "\n".join(lines)


def answer_of(text: str) -> dict[str, Any]:
    """The JSON object in the AI's answer (inside a code fence or not)."""
    m = re.search(r"\{.*\}", text, re.DOTALL)
    if not m:
        raise ValueError("no JSON object")
    got: dict[str, Any] = json.loads(m.group())  # it starts with "{": an object
    return got


def texts(value: Any, most: int, longest: int) -> list[str] | None:
    """A list of short texts as the job's answer takes them (anything else left out)."""
    if not isinstance(value, list):
        return None
    out = [v.strip() for v in value if isinstance(v, str) and v.strip() and len(v.strip()) <= longest]
    return out[:most] or None


def text(value: Any, longest: int) -> str | None:
    return value.strip()[:longest] or None if isinstance(value, str) else None


def days(value: Any) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def filters_of(raw: Any) -> TalentWrittenFilters:
    f = raw if isinstance(raw, dict) else {}
    return TalentWrittenFilters.model_validate(
        {
            "availability": texts(f.get("availability"), 10, 40),
            "workAuthorization": texts(f.get("workAuthorization"), 10, 40),
            "nationality": texts(f.get("nationality"), 50, 10),
            "residence": texts(f.get("residence"), 50, 10),
            "industry": texts(f.get("industry"), 30, 100),
            "skills": texts(f.get("skills"), 20, 100),
            "skillsMatch": text(f.get("skillsMatch"), 10),
            "specialization": texts(f.get("specialization"), 30, 100),
            "certifications": texts(f.get("certifications"), 20, 100),
            "location": text(f.get("location"), 100),
            "noticeMaxDays": days(f.get("noticeMaxDays")),
            "updatedWithinDays": days(f.get("updatedWithinDays")),
        }
    )


def run(payload: TalentWriteSearchJob, deps: Deps) -> list[FollowUp]:
    boolean: str | None = None
    filters = TalentWrittenFilters()
    error = model = None
    input_tokens = output_tokens = 0
    try:
        ai = deps.provider(payload.ai)
        if ai is None:
            error = "the AI is switched off in the AI worker (HP_AI_PROVIDER is off)"
        else:
            done = ai.complete(SYSTEM, prompt(payload), max_tokens=700)
            model, input_tokens, output_tokens = done.model, done.input_tokens, done.output_tokens
            got = answer_of(done.text)
            boolean = text(got.get("boolean"), 1000)
            filters = filters_of(got.get("filters"))
    except ProviderError as exc:
        error = str(exc)
    except (ValueError, json.JSONDecodeError):
        error = "its answer could not be read"
    log.info("search written", extra={"writing_id": payload.writingId.root, "ok": error is None})
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.talent_search_written,
            payload=TalentSearchWrittenJob(
                writingId=payload.writingId,
                boolean=boolean,
                filters=filters,
                error=(error or "")[:500] or None,
                model=model,
                inputTokens=input_tokens,
                outputTokens=output_tokens,
            ),
        )
    ]
