"""company.read_benefits: read a client's benefits (pasted into Bola's chat,
or a file dropped on it) into the agency's benefits template, and send what
was read back to Go (company.benefits_read), which keeps it for the recruiter
to review in the Benefits form. Nothing is saved to the benefits here.

The text comes from the repository's own extraction (PDF, Word, pictures by
OCR); pasted text arrives as a text file (benefits_text.py). The AI answers
with JSON naming template items by key (benefits_prompt.py): an item the text
does not mention is left out (never guessed), and what fits no item is a "not
placed" list. A long text is read in parts, a call each, and joined. An answer
of no use (no JSON, or most figures left out) is asked for once more. The
answer is mapped to the contract without dropping anything quietly
(benefits_answer.py) and checked against the text in code
(benefits_check.py): a benefit the AI saw and then left out is filled in as
the text names it, and a fact left out or cut short is listed for the
recruiter as "Check these". What was read in full is then put in short, a line
a fact, by one more call that code checks against it (benefits_short.py): an
item it cannot put in short stays as it was read. The text, and any amount in
it, is never logged.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field, replace
from typing import TYPE_CHECKING, Any

from ..contracts import CompanyBenefitsReadJob, CompanyReadBenefitsJob, JobKind
from ..cvstudio import answer_json
from ..download import DownloadError, FileTooLargeError, GiveUpError
from ..providers import Completion, CutOffError, Provider, ProviderError
from ..queue import FollowUp
from .benefits_answer import fitted, mapped
from .benefits_check import MAX_CHECKS, Form, checks, lost_of, missing, mostly_lost, passed_over, texts
from .benefits_names import named_in
from .benefits_prompt import AGAIN, SYSTEM, prompt
from .benefits_short import Ask, in_short
from .benefits_short_prompt import SYSTEM as SHORT
from .benefits_text import in_parts, source_of

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py
MAX_ANSWER_TOKENS = 8000  # every fact in full: a grade matrix answers 3,000 tokens or more (1.254.1)
KEYS = ("benefits", "grades", "preOffer", "notPlaced", "seen")  # of its answer

AI_OFF = "The AI is switched off in the AI worker, so Bola cannot read benefits."
NOT_JSON = "Bola could not make sense of the AI's answer. Try again."
TOO_LARGE = "The file is too large for Bola to read."
GONE = "Bola could not get the file to read. Paste the text or drop the file again."
COULD_NOT = "Bola could not read these benefits. Try again, or paste the text."
PART_UNREAD = (
    "Part {n} of {of} of the text was not read ({why}), from “{start}”. Paste it to Bola on its own."
)
NAME_ONLY = "{name} was missed at first, so only its name was filled in ({words}): compare it with “{where}”"


@dataclass
class _Answers:
    """What the AI answered, part by part, joined as one answer."""

    answer: dict[str, Any] = field(
        default_factory=lambda: {"grades": [], "benefits": [], "preOffer": [], "notPlaced": []}
    )
    seen: dict[str, Any] = field(default_factory=dict)  # the item each benefit the text names goes to
    read: list[str] = field(default_factory=list)  # the parts it answered
    notes: list[str] = field(default_factory=list)
    error: str | None = None  # why the first part that failed did
    silent: bool = False  # it gave no answer when asked to put items in short: not asked again
    model: str | None = None
    input_tokens: int = 0
    output_tokens: int = 0

    def add(self, answer: dict[str, Any], part: str) -> None:
        self.read.append(part)
        for name, had in self.answer.items():
            more = answer.get(name)
            had.extend(more if isinstance(more, list) else [])
        seen = answer.get("seen")
        for name, key in seen.items() if isinstance(seen, dict) else ():
            self.seen[name] = self.seen.get(name) or key

    def grades(self) -> list[str]:
        return [g for g in self.answer["grades"] if isinstance(g, str)]


@dataclass(frozen=True)
class _Reader:
    """Asks the AI about one part of the text at a time."""

    ai: Provider
    payload: CompanyReadBenefitsJob
    deps: Deps
    out: _Answers

    def _asked(self, user: str, system: str = SYSTEM, keys: tuple[str, ...] = KEYS) -> dict[str, Any] | None:
        self.deps.keep_alive()  # each call may take its whole time: the job is still this worker's
        try:
            done = self.ai.complete(system, user, max_tokens=MAX_ANSWER_TOKENS)
        except CutOffError as exc:
            self._spent(exc.done)
            raise
        self._spent(done)
        if done.cut_off:
            raise CutOffError(done)
        return answer_json(done.text, *keys)

    def short(self, user: str) -> dict[str, Any] | None:
        """The AI's answer when it is asked to put what was read in short; None leaves it as it was read.
        One that gives no answer is not waited for again: the reading is there."""
        if self.out.silent:
            return None
        try:
            ai = self.deps.provider(self.payload.ai)  # none of these answers takes minutes
            return None if ai is None else replace(self, ai=ai)._asked(user, SHORT, ("items",))
        except CutOffError:
            return None
        except ProviderError:
            self.out.silent = True
            return None

    def _spent(self, done: Completion) -> None:
        """What a call cost counts whatever its answer is worth: one cut off is the dearest there is."""
        self.out.model = done.model
        self.out.input_tokens += done.input_tokens
        self.out.output_tokens += done.output_tokens

    def answered(self, n: int, of: int, part: str) -> dict[str, Any] | None:
        """The answer to a part, asked for once more when it is no JSON (one stray quote would lose a
        page or more of the client's benefits) or leaves out most of the part's figures."""
        user = prompt(self.payload, part, n=n, of=of, grades=self.out.grades())
        answer = self._asked(user)
        if answer is None:
            return self._asked(user)
        found, _ = mapped(answer, self.payload, part)
        if not mostly_lost(part, found):
            return answer
        try:
            fuller = self._asked("\n".join([user, "", AGAIN, *missing(part, found)[:MAX_CHECKS]]))
        except ProviderError:  # the first answer stands, and what it lacks is told to the recruiter
            return answer
        if fuller is None:
            return answer
        lost = lost_of(part, mapped(fuller, self.payload, part)[0])
        return fuller if lost < lost_of(part, found) else answer


def _ask(reader: _Reader, parts: list[str]) -> None:
    """The AI's answer for each part of the text. A part it does not answer is told to the recruiter,
    and what the others say is kept; none answered is a failed reading."""
    out = reader.out
    for n, part in enumerate(parts, 1):
        why = None
        try:
            answer = reader.answered(n, len(parts), part)
            if answer is None:
                why = NOT_JSON
            else:
                out.add(answer, part)
        except ProviderError as exc:  # its text is safe to show (never the provider's own words)
            why = str(exc)
        if why is not None:
            out.error = out.error or why
            start = " ".join(part.split())[:80]
            out.notes.append(PART_UNREAD.format(n=n, of=len(parts), why=why.rstrip("."), start=start))


def _in_short(found: dict[str, Any], labels: dict[str, str], ask: Ask) -> dict[str, Any]:
    """The reading put in short; as it was read when that goes wrong: it is never worth the reading."""
    try:
        return in_short(found, labels, ask)
    except Exception as exc:  # noqa: BLE001 - said, never its text
        log.warning("benefits kept as read", extra={"error": type(exc).__name__})
        return found


def reading(
    answer: dict[str, Any],
    payload: CompanyReadBenefitsJob,
    text: str,
    notes: list[str] | None = None,
    ask: Ask | None = None,
) -> dict[str, Any]:
    """The AI's answer as the contract has it (template keys only, each once; Go checks again), put in
    short by asking once more (ask), with what the reader's own check of all it read against the text it
    was given found for the recruiter to look at, after what they should know of how it was read (notes)."""
    form = Form({it.key: it.label for it in payload.benefits}, {it.key: it.label for it in payload.preOffer})
    found, cut = mapped(answer, payload, text)
    seen = answer.get("seen")
    lost = passed_over(text, found, form, seen if isinstance(seen, dict) else {})
    if lost:  # what the AI saw and did not fill in goes to the item it said, as the text names it
        named = [{"key": key, "value": m.words} for key, m in lost]
        found, cut = mapped({**answer, "benefits": [*(answer.get("benefits") or []), *named]}, payload, text)
        cut += [  # one the form had no room left for is listed as missing instead
            NAME_ONLY.format(name=m.name, words=m.words, where=m.where)
            for _, m in lost
            if any(named_in(m.name, t) for t in texts(found))
        ]
    labels = {**form.benefits, **form.steps}
    shown, over = fitted(_in_short(found, labels, ask) if ask is not None else found, labels)
    return {**shown, "checkThese": checks(text, found, [*(notes or []), *over, *cut], form)}


def run(payload: CompanyReadBenefitsJob, deps: Deps) -> list[FollowUp]:
    found: dict[str, Any] = {"grades": [], "benefits": [], "preOffer": [], "notPlaced": [], "checkThese": []}
    error = None
    asked = _Answers()
    try:
        data = deps.download(payload.downloadUrl, deps.max_download_bytes)
        source = source_of(payload.contentType, data, deps.ocr, deps.limits)
        error = source.error
        if source.text is not None:
            ai = deps.provider(payload.ai, long=True)  # every fact of a dense grade matrix: minutes
            if ai is None:
                error = AI_OFF
            else:
                parts, notes = in_parts(source.text)
                reader = _Reader(ai, payload, deps, asked)
                _ask(reader, parts)
                if asked.read:
                    notes = [*source.notes, *notes, *asked.notes]
                    answer = {**asked.answer, "seen": asked.seen}
                    found = reading(answer, payload, "\n\n".join(asked.read), notes, reader.short)
                else:
                    error = asked.error
    except ProviderError as exc:  # its text is safe to show (never the provider's own words)
        error = str(exc)
    except FileTooLargeError:
        error = TOO_LARGE
    except GiveUpError:
        error = GONE
    except DownloadError:
        raise  # the file server busy: tried again (and, given up, Go ends the reading)
    except Exception as exc:  # noqa: BLE001 - a wrong-shaped answer or a failed extraction: said, never its text
        log.warning(
            "benefits reading failed",
            extra={"reading_id": payload.readingId.root, "error": type(exc).__name__},
        )
        error = COULD_NOT
    # Counts only: never the text or what it says.
    log.info(
        "benefits read",
        extra={
            "reading_id": payload.readingId.root,
            "ok": error is None,
            "parts": len(asked.read),
            "benefits": len(found["benefits"]),
            "steps": len(found["preOffer"]),
            "checks": len(found["checkThese"]),
        },
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.company_benefits_read,
            payload=CompanyBenefitsReadJob.model_validate(
                {
                    "readingId": payload.readingId.root,
                    "status": "failed" if error else "done",
                    "error": error,
                    **found,
                    "model": asked.model,
                    "inputTokens": asked.input_tokens,
                    "outputTokens": asked.output_tokens,
                }
            ),
        )
    ]
