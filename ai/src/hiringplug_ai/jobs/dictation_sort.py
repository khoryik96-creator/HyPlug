"""dictation.sort: sort a recruiter's call notes, spoken in any order, into
the call's sections (RFL, LF, current salary...) with the company's AI, and
send them back to Go (dictation.sorted). Every number was replaced by a
placeholder (⟨1⟩, ⟨2⟩...) before the notes were queued, so no salary reaches
the AI; Go puts the numbers back and checks none was lost."""

from __future__ import annotations

import json
import logging
import re
from typing import TYPE_CHECKING, Any

from ..contracts import DictationSortedJob, DictationSortedText, DictationSortJob, JobKind
from ..providers import ProviderError
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py

SYSTEM = (
    "You sort a recruiter's notes from a phone call with a candidate (or a referee) into the call's "
    "sections. The notes were spoken in any order, as the call went; they may be the recruiter's own words "
    "or the call itself (both sides written down, without names). Move each part of the notes to the "
    "section it answers, in the recruiter's own words: never add, summarise, reword or translate, and "
    'leave nothing out. A part that answers no section goes to "other". Placeholders such as ⟨1⟩ '
    "stand for numbers: keep every placeholder exactly as written, each where its words go.\n"
    "Recruiters' shorthand: RFL = reason for leaving (the push factor: why they want to leave their "
    "current job); LF = looking for (the pull factor: what draws them to a new role); CS = current "
    "salary (pay, allowances, bonus now); ES = expected salary; NP = notice period.\n"
    'Answer with JSON only: {"sections": {"<key>": "<text>", ...}, "other": "<text>"}, using the keys '
    "given, and an empty string for a section the notes do not answer."
)


def prompt(payload: DictationSortJob) -> str:
    lines = ["Sections (key: what it is about):"]
    lines.extend(f"- {s.key}: {s.label}" for s in payload.sections)
    lines.append("")
    lines.append("Notes:")
    lines.append(payload.text)
    return "\n".join(lines)


def answer_of(text: str) -> dict[str, Any]:
    """The JSON object in the AI's answer (inside a code fence or not)."""
    m = re.search(r"\{.*\}", text, re.DOTALL)
    if not m:
        raise ValueError("no JSON object")
    got: dict[str, Any] = json.loads(m.group())  # it starts with "{": an object
    return got


def run(payload: DictationSortJob, deps: Deps) -> list[FollowUp]:
    sections: list[DictationSortedText] = []
    other: str | None = None
    error = model = None
    input_tokens = output_tokens = 0
    try:
        ai = deps.provider(payload.ai)
        if ai is None:
            error = "the AI is switched off in the AI worker (HP_AI_PROVIDER is off)"
        else:
            # The answer is about as long as the notes (JSON around them).
            budget = min(8000, 400 + len(payload.text) // 2)
            done = ai.complete(SYSTEM, prompt(payload), max_tokens=budget)
            model, input_tokens, output_tokens = done.model, done.input_tokens, done.output_tokens
            got = answer_of(done.text)
            raw = got.get("sections") or {}
            keys = {s.key for s in payload.sections}
            for key, text in raw.items() if isinstance(raw, dict) else []:
                if key in keys and isinstance(text, str) and text.strip():
                    sections.append(DictationSortedText(key=key, text=text.strip()[:20000]))
            other = str(got.get("other") or "").strip()[:20000] or None
    except ProviderError as exc:
        error = str(exc)
    except (ValueError, json.JSONDecodeError):
        error = "The AI's answer could not be read: the notes stay as spoken."
    log.info(
        "call notes sorted",
        extra={"sort_id": payload.sortId.root, "sections": len(sections), "ok": error is None},
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.dictation_sorted,
            payload=DictationSortedJob(
                sortId=payload.sortId,
                sections=sections,
                other=other,
                error=(error or "")[:500] or None,
                model=model,
                inputTokens=input_tokens,
                outputTokens=output_tokens,
            ),
        )
    ]
