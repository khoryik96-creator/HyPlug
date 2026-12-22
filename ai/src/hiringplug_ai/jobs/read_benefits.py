"""company.read_benefits: read a client's benefits (pasted into Bola's chat,
or a file dropped on it) into the agency's benefits template, and send what
was read back to Go (company.benefits_read), which keeps it for the recruiter
to review in the Benefits form. Nothing is saved to the benefits here.

The text comes from the repository's own extraction (PDF, Word, pictures by
OCR); pasted text arrives as a text file (benefits_text.py). The AI answers
with JSON naming template items by key (benefits_prompt.py): an item the text
does not mention is left out (never guessed), and what fits no item is a "not
placed" list. A long text is read in parts, a call each, and joined. The
answer is mapped to the contract without dropping anything quietly
(benefits_answer.py) and checked against the text in code
(benefits_check.py): a benefit the AI saw and then left out is filled in as
the text names it, and a fact left out or cut short is listed for the
recruiter as "Check these". The text, and any amount in it, is never logged.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from ..contracts import CompanyBenefitsReadJob, CompanyReadBenefitsJob, JobKind
from ..cvstudio import answer_json
from ..download import DownloadError, FileTooLargeError, GiveUpError
from ..providers import Provider, ProviderError
from ..queue import FollowUp
from .benefits_answer import mapped
from .benefits_check import checks, passed_over
from .benefits_prompt import SYSTEM, prompt
from .benefits_text import in_parts, source_of

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py
MAX_ANSWER_TOKENS = 8000  # every fact in full: a grade matrix answers 3,000 tokens or more (1.254.1)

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


def _answered(ai: Provider, user: str, out: _Answers, deps: Deps) -> dict[str, Any] | None:
    """The answer to one part, asked for once more when it is no JSON: an answer spoilt by one stray
    quote would lose the whole part, a page or more of the client's benefits."""
    for again in (False, True):
        if again:
            deps.keep_alive()
        done = ai.complete(SYSTEM, user, max_tokens=MAX_ANSWER_TOKENS)
        out.model = done.model
        out.input_tokens += done.input_tokens
        out.output_tokens += done.output_tokens
        answer = answer_json(done.text)
        if answer is not None:
            return answer
    return None


def _ask(ai: Provider, payload: CompanyReadBenefitsJob, parts: list[str], deps: Deps) -> _Answers:
    """The AI's answer for each part of the text. A part it does not answer is told to the recruiter,
    and what the others say is kept; none answered is a failed reading."""
    out = _Answers()
    for n, part in enumerate(parts, 1):
        why = None
        try:
            if n > 1:
                deps.keep_alive()  # each call may take its whole time: the job is still this worker's
            answer = _answered(ai, prompt(payload, part, n=n, of=len(parts), grades=out.grades()), out, deps)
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
    return out


def reading(
    answer: dict[str, Any], payload: CompanyReadBenefitsJob, text: str, notes: list[str] | None = None
) -> dict[str, Any]:
    """The AI's answer as the contract has it (template keys only, each once; Go checks again), with
    what the reader's own check of it against the text it was given found for the recruiter to look
    at, after what they should know of how it was read (notes)."""
    found, cut = mapped(answer, payload, text)
    keys = {it.key for it in payload.benefits}
    seen = answer.get("seen")
    lost = passed_over(text, found, _labels(found, payload), seen if isinstance(seen, dict) else {}, keys)
    if lost:  # what the AI saw and did not fill in goes to the item it said, as the text names it
        named = [{"key": key, "value": m.words} for key, m in lost]
        found, cut = mapped({**answer, "benefits": [*(answer.get("benefits") or []), *named]}, payload, text)
        cut += [NAME_ONLY.format(name=m.name, words=m.words, where=m.where) for _, m in lost]
    found["checkThese"] = checks(text, found, [*(notes or []), *cut], _labels(found, payload))
    return found


def _labels(found: dict[str, Any], payload: CompanyReadBenefitsJob) -> list[str]:
    """The names of the items filled in: each says what its value is of."""
    filled = {b["key"] for b in found["benefits"]} | {s["key"] for s in found["preOffer"]}
    return [it.label for it in [*payload.benefits, *payload.preOffer] if it.key in filled]


def run(payload: CompanyReadBenefitsJob, deps: Deps) -> list[FollowUp]:
    found: dict[str, Any] = {"grades": [], "benefits": [], "preOffer": [], "notPlaced": [], "checkThese": []}
    error = None
    asked = _Answers()
    try:
        data = deps.download(payload.downloadUrl, deps.max_download_bytes)
        source = source_of(payload.contentType, data, deps.ocr, deps.limits)
        error = source.error
        if source.text is not None:
            ai = deps.provider(payload.ai)
            if ai is None:
                error = AI_OFF
            else:
                parts, notes = in_parts(source.text)
                asked = _ask(ai, payload, parts, deps)
                if asked.read:
                    notes = [*source.notes, *notes, *asked.notes]
                    found = reading(
                        {**asked.answer, "seen": asked.seen}, payload, "\n\n".join(asked.read), notes
                    )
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
