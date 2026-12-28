"""dictation.sort: sort a recruiter's call notes, spoken in any order, into
the call's sections (RFL, LF, current salary...) with the company's AI, and
send them back to Go (dictation.sorted). Every number was replaced by a
placeholder (⟨1⟩, ⟨2⟩...) before the notes were queued, so no salary reaches
the AI; Go puts the numbers back and checks none was lost. The AI sees each as
a code in no order, for it cannot count those itself, and is asked once more
when its figures do not stand where they were said (dictation_sort_figures.py).

A recorded call (kind call: both sides, as the speech model wrote them) is
not moved word for word: each section gets full notes of what was said
about it (every specific; a short answer with what it answers), without the
small talk. A note said aloud on any
record, or a call recorded into one (kind note), has no sections: it comes
back as notes, one point a line, in "other" (a call's with every specific and
a short answer with what it answers, 1.215.1).

Every line the AI wrote is kept, wherever it wrote it (dictation_sort_answer.py),
and shown as soon as it is written, while the AI writes the rest
(dictation_sort_parts.py, 1.291.0). A call's notes are asked for in shares, by
about four questions at the same moment (dictation_sort_shares.py, 1.292.0).

With the AI off, its limit used, failing or giving no answer of use (1.195.0),
a call's notes are sorted roughly instead, on this server and free: each
sentence, as said, in the section nearest in meaning (meaning/rough_sort.py).
A note still needs the AI, as does any sort when the meaning model is not
installed."""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from contextvars import copy_context
from dataclasses import dataclass, field
from functools import partial
from typing import TYPE_CHECKING, Any

from ..contracts import (
    DictationNotesKind,
    DictationSortedJob,
    DictationSortedText,
    DictationSortJob,
    DictationSortPartJob,
    JobKind,
)
from ..meaning.rough_sort import rough_sort
from ..providers import Completion, CutOffError, Provider, ProviderError
from ..providers.stream import complete_streaming
from ..queue import FollowUp
from .dictation_sort_answer import placed, read
from .dictation_sort_figures import Fit, Hidden
from .dictation_sort_parts import Parts
from .dictation_sort_shares import Share, question, shares, together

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
# What the AI is told of the hidden figures; the codes in the examples are ones no text gets.
CODES = (
    "Codes such as ⟨q74⟩ stand for numbers (salaries, fees, dates, times, notice): copy each code you use "
    "exactly, every letter and digit, with the words it was said with. The same code is the same number. "
    "The codes have no order and their digits say nothing about the numbers. A number said in words (six "
    "people, two months) has no code and stays in words: never make up a code, never write a figure "
    "yourself.\n"
)

SYSTEM = (
    "You sort a recruiter's notes from a phone call with a candidate, a referee, or a client's contact "
    "(a hiring manager or HR, on business development or an update) into the call's "
    "sections. The notes were spoken in any order, as the call went; they may be the recruiter's own words "
    "or the call itself (both sides written down, without names). Move each part of the notes to the "
    "section it answers, in the recruiter's own words: never add, summarise, reword or translate, and "
    'leave nothing out. A part that answers no section goes to "other". Codes such as ⟨q74⟩ stand for '
    "numbers: keep every code exactly as written, every letter and digit, with the words it was said with. "
    "The codes have no order and their digits say nothing about the numbers.\n" + SHORTHAND + ANSWER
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
    'with what it answers ("- Managed a team: yes, ⟨q74⟩ people for ⟨q29⟩ years"), never the question alone. '
    "Do not merge separate points, shorten a reason to a word, or leave a detail out because it seems "
    "small; the recruiter decides what matters (within the room given with the notes, the fullest notes "
    "it holds). Keep the language spoken (never translate). Leave out "
    "only greetings, small talk and filler; never add what was not said. What matters for the role, the "
    'candidate or the client but answers no section goes to "other", noted the same way. '
    + CODES
    + SHORTHAND
    + ANSWER
)


SYSTEM_NOTE = (
    "You write a recruiter's note for a record in their recruitment system (a candidate, a contact at a "
    "client, a company or a job). It was said aloud and written down by a speech model, so it may have "
    "filler words, repeats, corrections and misheard words; it may be the recruiter's own words or a "
    "recorded phone call, both sides run together without names. Write it as clear notes: one point "
    'a line, each starting with "- ", correct grammar and punctuation, in the order it matters. Keep every '
    "fact, name, date and commitment said, and the recruiter's own open questions and things to do; on a "
    "call, keep every specific the other person gave and note a short answer with what it answers "
    '("- Managed a team: yes, ⟨q74⟩ people"), never the question alone; always leave out filler, greetings '
    "and small talk; never "
    "add, guess or translate (keep the language spoken). "
    + CODES
    + 'Answer with JSON only: {"sections": {}, "other": "<the notes>"}.'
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
    """The JSON object in the AI's answer, with all it wrote in it."""
    return read(text)


AI_OFF = "Sorting the notes needs the AI, which is off or has used its limit: your notes stay as spoken."
# In the words Go has for a number lost or made up (sort_domain.go).
LOST = "The AI did not keep every number in the notes: nothing was sorted, the notes stay as spoken."


@dataclass
class Spent:
    """What the AI's answers cost, one of no use too; they come on several threads."""

    model: str | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    answers: int = 0
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def add(self, done: Completion) -> None:
        with self._lock:
            self.model = done.model
            self.input_tokens += done.input_tokens
            self.output_tokens += done.output_tokens
            self.answers += 1


@dataclass(frozen=True)
class Notes:
    """An answer of the AI, its figures Go's placeholders again."""

    sections: Sequence[DictationSortedText]
    other: str | None
    fit: Fit
    refused: bool  # its figures cannot be trusted: asked once more, and failing that not used


def noted(ai: Provider, payload: DictationSortJob, deps: Deps, spent: Spent) -> Notes:
    """The AI's notes: of one answer, or, for a recorded call, of about four asked for at the same moment."""
    hidden = Hidden(payload.text)
    asked = payload.model_copy(update={"text": hidden.text})
    ours = shares(hidden.text, payload.sections) if is_call(payload) and payload.sections else []

    def tell(sections: list[DictationSortedText], other: str | None) -> None:
        part = DictationSortPartJob(sortId=payload.sortId, sections=sections, other=other)
        deps.tell(FollowUp(queue=RESULT_QUEUE, kind=JobKind.dictation_sort_part, payload=part))

    parts = Parts(tell, payload.sections, hidden, answers=max(1, len(ours)))
    ask = _Asking(ai, asked, hidden, deps, spent, parts, began=time.monotonic(), shares=len(ours))
    if len(ours) < 2:
        return ask.for_notes(*instructions(asked))
    room = CALL_ROOM // len(ours)
    with ThreadPoolExecutor(len(ours), thread_name_prefix="notes") as pool:
        # Each on its own copy of the context: what it logs names the job.
        futures = [
            pool.submit(
                copy_context().run, ask.for_share, question(asked.text, asked.sections, share, room), n
            )
            for n, share in enumerate(ours)
        ]
    return _one_of([(share, future.result()) for share, future in zip(ours, futures, strict=True)], asked)


def _one_of(answers: list[tuple[Share, Notes]], asked: DictationSortJob) -> Notes:
    """The shares' notes as one: refused when one of them is, as the others do not have what it was for."""
    sections, other = together([(share, (n.sections, n.other)) for share, n in answers], asked.sections)
    notes = [notes for _, notes in answers]
    return Notes(sections, other, Fit.of([n.fit for n in notes]), any(n.refused for n in notes))


@dataclass(frozen=True)
class _Asking:
    """The questions of one sort, each answered by itself (parts and spent are all theirs)."""

    ai: Provider
    asked: DictationSortJob  # its figures codes
    hidden: Hidden
    deps: Deps
    spent: Spent
    parts: Parts
    began: float
    shares: int = 1

    def _answer(self, system: str, user: str, number: int) -> Notes:
        most = budget(self.asked)
        if self.shares > 1:  # each writes a part of the notes
            most = max(2000, most // 2)
        try:
            if is_note(self.asked):  # no boxes to show it in: it comes back whole
                done = self.ai.complete(system, user, max_tokens=most)
            else:
                shown = partial(self.parts.add, answer=number)
                done = complete_streaming(self.ai, system, user, max_tokens=most, on_text=shown)
        except CutOffError as exc:
            self.spent.add(exc.done)
            raise
        self.spent.add(done)
        boxes, rest = placed(answer_of(done.text), self.asked.sections)
        texts = [
            *((box.key, self.hidden.back(box.text)) for box in boxes),
            ("", self.hidden.back(rest or "")),
        ]
        call = is_call(self.asked)
        own = not (call or is_note(self.asked))  # a person's own notes: Go wants every number
        fit = self.hidden.fit("\n".join(text for _, text in texts), every=own)
        if call:  # kept whole: a number the AI made up can be looked up in it
            texts = [(key, self.hidden.marked(text)) for key, text in texts]
        *sections, (_, other) = texts
        return Notes(
            [DictationSortedText(key=key, text=text) for key, text in sections],
            other if rest is not None else None,
            fit,
            refused=fit.useless if call else fit.wrong,
        )

    def _again(self, number: int) -> bool:
        """Whether the AI may be asked once more: only while half of the job's time is left (lane.within:
        shorter than its page waits), the first answer's waits for a busy provider counted too."""
        within = self.deps.within
        if within and time.monotonic() - self.began > within / 2:
            return False
        self.parts.again(number)
        self.deps.keep_alive()  # a second answer may take its whole time: the job is still this worker's
        return True

    def for_notes(self, system: str, user: str, number: int = 0) -> Notes:
        """An answer: asked once more when its figures cannot be trusted, the better one kept."""
        first = self._answer(system, user, number)
        if not first.refused or not self._again(number):
            return first
        try:
            second = self._answer(system, user, number)
        except (ProviderError, ValueError, RecursionError):
            return first
        return second if second.fit.better_than(first.fit) else first

    def for_share(self, user: str, number: int) -> Notes:
        """One share's answer: asked once more too when none came, as the others' are no use without it."""
        try:
            return self.for_notes(SYSTEM_CALL, user, number)
        except (ProviderError, ValueError, RecursionError):
            if not self._again(number):
                raise
        return self._answer(SYSTEM_CALL, user, number)


def run(payload: DictationSortJob, deps: Deps) -> list[FollowUp]:
    sections: list[DictationSortedText] = []
    other: str | None = None
    error: str | None = None
    fit: Fit | None = None
    spent = Spent()
    try:
        if payload.rough:
            error = AI_OFF  # unless sorted roughly, below
        elif (ai := deps.provider(payload.ai, long=is_long(payload))) is None:
            error = "the AI is switched off in the AI worker (HP_AI_PROVIDER is off)"
        else:
            notes = noted(ai, payload, deps, spent)
            fit = notes.fit
            if notes.refused:
                error = LOST
            else:
                sections, other = [*notes.sections], notes.other
    except ProviderError as exc:
        error = str(exc)
    except (ValueError, RecursionError):  # not the JSON asked for, or nested without end
        error = "The AI's answer could not be read: the notes stay as spoken."
    rough = False
    if error is not None and not is_note(payload) and payload.sections:
        # The AI off, its limit used, or no answer of use: sorted roughly by meaning,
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
            # How many figures the AI's notes had and the share beside their words: never which.
            "answers": spent.answers,
            "figures": fit.figures if fit else None,
            "figures_lost": fit.lost if fit else None,
            "figures_fit": round(fit.share, 2) if fit and fit.compared else None,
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
                model=spent.model,
                inputTokens=spent.input_tokens,
                outputTokens=spent.output_tokens,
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
