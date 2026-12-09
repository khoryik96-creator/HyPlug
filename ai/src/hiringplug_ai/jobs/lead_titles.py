"""lead_titles.suggest: the job titles to look for ads under, for Lead finder.

From what a CV says (its job titles, skills, years of work and seniority) and
the places the recruiter looks in, the AI suggests the titles employers would
put on ads for this person, and a few search keywords, and sends them back to
Go (lead_titles.suggested). Only those facts are sent: never the candidate's
name, contacts, employers' names, pay or the CV's text (the API picks the
facts out and takes money out of them before queueing the job)."""

from __future__ import annotations

import json
import logging
import re
from typing import TYPE_CHECKING, Any

from ..contracts import JobKind, LeadTitlesSuggestedJob, LeadTitlesSuggestJob
from ..providers import ProviderError
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py
MAX_TOKENS = 400
MOST = 12

SYSTEM = (
    "You help a recruiter find job ads for a candidate. From the candidate's job titles, skills, years of "
    "work and seniority, suggest the job titles employers would put on ads this person should apply for: "
    "the titles they have held, the usual other names for them, and the next step up when their years "
    'support it. Write titles as ads do (for example "Senior Accountant", not "accounting"), in English, '
    "at most 8, best first. Add up to 6 short search keywords (skills or tools an ad would name). Never "
    "invent a field the candidate has not worked in.\n"
    'Answer with JSON only: {"titles": ["..."], "keywords": ["..."]}.'
)


def prompt(payload: LeadTitlesSuggestJob) -> str:
    lines: list[str] = []
    if payload.targetRole:
        lines.append(f"The role the recruiter wants: {payload.targetRole}")
    titles = "; ".join(t.root for t in payload.titles) or "(none read)"
    lines.append(f"Job titles on the CV: {titles}")
    if payload.skills:
        lines.append("Skills: " + "; ".join(s.root for s in payload.skills))
    if payload.years is not None:
        lines.append(f"Years of work: {payload.years}")
    if payload.seniority:
        lines.append(f"Seniority: {payload.seniority}")
    if payload.places:
        lines.append("Looking for ads in: " + "; ".join(p.root for p in payload.places))
    return "\n".join(lines)


def answer_of(text: str) -> dict[str, Any]:
    """The JSON object in the AI's answer (inside a code fence or not)."""
    m = re.search(r"\{.*\}", text, re.DOTALL)
    if not m:
        raise ValueError("no JSON object")
    got = json.loads(m.group())
    if not isinstance(got, dict):
        raise TypeError("not an object")
    return got


def texts(value: Any, longest: int) -> list[str]:
    """Distinct short texts, as the result job takes them (anything else left out)."""
    if not isinstance(value, list):
        return []
    out: list[str] = []
    for v in value:
        if not isinstance(v, str):
            continue
        t = " ".join(v.split())
        if t and len(t) <= longest and t.casefold() not in {o.casefold() for o in out}:
            out.append(t)
    return out[:MOST]


def run(payload: LeadTitlesSuggestJob, deps: Deps) -> list[FollowUp]:
    titles: list[str] = []
    keywords: list[str] = []
    error = model = None
    input_tokens = output_tokens = 0
    try:
        ai = deps.provider(payload.ai)
        if ai is None:
            error = "the AI is switched off in the AI worker (HP_AI_PROVIDER is off)"
        else:
            done = ai.complete(SYSTEM, prompt(payload), max_tokens=MAX_TOKENS)
            model, input_tokens, output_tokens = done.model, done.input_tokens, done.output_tokens
            got = answer_of(done.text)
            titles, keywords = texts(got.get("titles"), 100), texts(got.get("keywords"), 60)
    except ProviderError as exc:
        error = str(exc)
    except (ValueError, TypeError):  # JSONDecodeError is a ValueError
        error = "its answer could not be read"
    log.info(
        "lead titles suggested",
        extra={"suggestion_id": payload.suggestionId.root, "titles": len(titles), "ok": error is None},
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.lead_titles_suggested,
            payload=LeadTitlesSuggestedJob.model_validate(
                {
                    "suggestionId": payload.suggestionId,
                    "titles": titles,
                    "keywords": keywords,
                    "error": (error or "")[:500] or None,
                    "model": model,
                    "inputTokens": input_tokens,
                    "outputTokens": output_tokens,
                }
            ),
        )
    ]
