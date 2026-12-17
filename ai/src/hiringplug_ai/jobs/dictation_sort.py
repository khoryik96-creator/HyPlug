"""dictation.sort: sort a recruiter's call notes, spoken in any order, into
the call's sections (RFL, LF, current salary...) with the company's AI, and
send them back to Go (dictation.sorted). Every number was replaced by a
placeholder (⟨1⟩, ⟨2⟩...) before the notes were queued, so no salary reaches
the AI; Go puts the numbers back and checks none was lost.

A recorded call (kind call: both sides, as the speech model wrote them) is
not moved word for word: each section gets full notes of what was said
about it (every specific; a short answer with what it answers), without the
small talk. A note said aloud on any
record, or a call recorded into one (kind note), has no sections: it comes
back as notes, one point a line, in "other" (a call's with every specific and
a short answer with what it answers, 1.215.1).

With the AI off, its limit used, or failing (1.195.0), a call's notes are
sorted roughly instead, on this server and free: each sentence, as said, in
the section nearest in meaning (meaning/rough_sort.py). A note still needs
the AI, as does any sort when the meaning model is not installed."""

from __future__ import annotations

import json
import logging
import re
from typing import TYPE_CHECKING, Any

from ..contracts import DictationNotesKind, DictationSortedJob, DictationSortedText, DictationSortJob, JobKind
from ..meaning.rough_sort import rough_sort
from ..providers import ProviderError
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py
MAX_ROUGH = 100000  # a rough sort keeps every word of the call (at most 100,000 characters)

SHORTHAND = (
    "Recruiters' shorthand: RFL = reason for leaving (the push factor: why they want to leave their "
    "current job); LF = looking for (the pull factor: what draws them to a new role); CS = current "
    "salary (pay, allowances, bonus now); ES = expected salary; NP = notice period.\n"
)
ANSWER = (
    'Answer with JSON only: {"sections": {"<key>": "<text>", ...}, "other": "<text>"}, using the keys '
    "given, and an empty string for a section the notes do not answer."
)

SYSTEM = (
    "You sort a recruiter's notes from a phone call with a candidate, a referee, or a client's contact "
    "(a hiring manager or HR, on business development or an update) into the call's "
    "sections. The notes were spoken in any order, as the call went; they may be the recruiter's own words "
    "or the call itself (both sides written down, without names). Move each part of the notes to the "
    "section it answers, in the recruiter's own words: never add, summarise, reword or translate, and "
    'leave nothing out. A part that answers no section goes to "other". Placeholders such as ⟨1⟩ '
    "stand for numbers: keep every placeholder exactly as written, each where its words go.\n"
    + SHORTHAND
    + ANSWER
)

# The most a call's notes may be, all sections together: a screening call's notes (and a
# contact's call notes) are saved in at most 10,000 characters with their labels, and this
# stays well inside the answer's tokens, so nothing is cut off (1.215.1).
CALL_ROOM = 8000

# A recorded call (1.215.1, owner: "the screening call tend to be oversimplified by ai"): full
# notes with every specific, a short answer kept with what it answers, nothing merged or cut down.
SYSTEM_CALL = (
    "You take notes from a recorded phone call between a recruiter and a candidate, a referee about a "
    "candidate, or a client's contact (a hiring manager or HR, on business development or an update on "
    "the roles). The call was written down by a speech model: both sides run together, without names or "
    "who is speaking, and some words may be misheard. For each section, write full, detailed notes of "
    "what the other person said about it, as a recruiter's screening notes: one point a line, each "
    'starting with "- ". Keep every specific they gave: companies, roles and titles, team size and who '
    "they report to, scope, products, clients, tools and systems, dates and how long, reasons and what "
    "lies behind them, other interviews and offers, conditions, and who decides. A short answer is noted "
    'with what it answers ("- Managed a team: yes, ⟨1⟩ people for ⟨2⟩ years"), never the question alone. Do '
    "not merge separate points, shorten a reason to a word, or leave a detail out because it seems "
    "small; the recruiter decides what matters (within the room given with the notes, the fullest notes "
    "it holds). Keep the language spoken (never translate). Leave out "
    "only greetings, small talk and filler; never add what was not said. What matters for the role, the "
    'candidate or the client but answers no section goes to "other", noted the same way. Placeholders '
    "such as ⟨1⟩ stand for numbers (salaries, fees, dates, notice): copy each one you use exactly as "
    "written, and never write a figure yourself.\n" + SHORTHAND + ANSWER
)


SYSTEM_NOTE = (
    "You write a recruiter's note for a record in their recruitment system (a candidate, a contact at a "
    "client, a company or a job). It was said aloud and written down by a speech model, so it may have "
    "filler words, repeats, corrections and misheard words; it may be the recruiter's own words or a "
    "recorded phone call, both sides run together without names. Write it as clear notes: one point "
    'a line, each starting with "- ", correct grammar and punctuation, in the order it matters. Keep every '
    "fact, name, date and commitment said, and the recruiter's own open questions and things to do; on a "
    "call, keep every specific the other person gave and note a short answer with what it answers "
    '("- Managed a team: yes, ⟨1⟩ people"), never the question alone; always leave out filler, greetings '
    "and small talk; never "
    "add, guess or translate (keep the language spoken). Placeholders such as ⟨1⟩ stand for numbers: copy "
    "each one you use exactly as written, and never write a figure yourself.\n"
    'Answer with JSON only: {"sections": {}, "other": "<the notes>"}.'
)


def prompt(payload: DictationSortJob) -> str:
    if is_note(payload):
        return "Said:\n" + payload.text
    lines = ["Sections (key: what it is about):"]
    lines.extend(f"- {s.key}: {s.label}" for s in payload.sections)
    lines.append("")
    if is_call(payload):
        lines.append(
            f"Room: all the notes together (every section and other) at most about {CALL_ROOM:,} characters."
        )
        lines.append("")
    lines.append("Notes:")
    lines.append(payload.text)
    return "\n".join(lines)


def is_call(payload: DictationSortJob) -> bool:
    return payload.kind == DictationNotesKind.call


def is_note(payload: DictationSortJob) -> bool:
    return payload.kind == DictationNotesKind.note


def is_long(payload: DictationSortJob) -> bool:
    """A recorded call takes the AI longer: a call, or a note longer than notes are."""
    return is_call(payload) or (is_note(payload) and len(payload.text) > 20000)


def instructions(payload: DictationSortJob) -> tuple[str, str]:
    """The system prompt and the request: a recorded call is noted, notes are moved, a note is written."""
    system = SYSTEM_NOTE if is_note(payload) else SYSTEM_CALL if is_call(payload) else SYSTEM
    return system, prompt(payload)


def budget(payload: DictationSortJob) -> int:
    """The answer's length in tokens: notes come back whole (JSON around them);
    a call comes back as full notes (1.215.1), still shorter than the call."""
    if is_call(payload):
        return min(6000, 1000 + len(payload.text) // 4)  # 6000: answered within the long timeout
    if is_note(payload):
        return min(6000, 400 + len(payload.text) // 3)
    return min(8000, 400 + len(payload.text) // 2)


def answer_of(text: str) -> dict[str, Any]:
    """The JSON object in the AI's answer (inside a code fence or not)."""
    m = re.search(r"\{.*\}", text, re.DOTALL)
    if not m:
        raise ValueError("no JSON object")
    # strict=False: a line break written as is inside a string (notes one point a line) is read too.
    got: dict[str, Any] = json.loads(m.group(), strict=False)  # it starts with "{": an object
    return got


AI_OFF = "Sorting the notes needs the AI, which is off or has used its limit: your notes stay as spoken."


def run(payload: DictationSortJob, deps: Deps) -> list[FollowUp]:
    sections: list[DictationSortedText] = []
    other: str | None = None
    error = model = None
    input_tokens = output_tokens = 0
    try:
        if payload.rough:
            error = AI_OFF  # unless sorted roughly, below
        elif (ai := deps.provider(payload.ai, long=is_long(payload))) is None:
            error = "the AI is switched off in the AI worker (HP_AI_PROVIDER is off)"
        else:
            done = ai.complete(*instructions(payload), max_tokens=budget(payload))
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
    rough = False
    if error is not None and not is_note(payload) and payload.sections:
        # The AI off, its limit used, or it failed: sorted roughly by meaning,
        # on this server, when the meaning model is here (else why stays).
        roughly = sort_roughly(payload, deps)
        if roughly is not None:
            (sections, other), error, rough = roughly, None, True
    log.info(
        "call notes sorted",
        extra={
            "sort_id": payload.sortId.root,
            "sections": len(sections),
            "call": is_call(payload),
            "rough": rough,
            "ok": error is None,
        },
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
                rough=rough or None,
            ),
        )
    ]


def sort_roughly(
    payload: DictationSortJob, deps: Deps
) -> tuple[list[DictationSortedText], str | None] | None:
    """Each sentence, as said, in the section nearest in meaning (rough_sort.py),
    or None when the meaning model is not installed."""
    meaning = deps.meaning()
    if meaning is None:
        return None
    got = rough_sort(payload.text, payload.sections, meaning.embed)
    sections = [DictationSortedText(key=k, text=t[:MAX_ROUGH]) for k, t in got.sections.items()]
    return sections, got.other[:MAX_ROUGH] or None
