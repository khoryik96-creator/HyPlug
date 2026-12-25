"""company.read_terms: read a client's terms of business (a file dropped on its
Documents or on Bola, or pasted) into the Terms form's fields, and send what
was read back to Go (company.terms_read), which keeps it for the recruiter to
review in that form. Nothing is saved to the terms here.

The text comes from the repository's own extraction (PDF, Word, pictures and
scans by OCR), as a client's benefits do (benefits_text.py). The AI answers
once with the rates as the document words them (terms_prompt.py); code turns
them into the form's bands and days and checks every figure against the
document (terms_answer.py): one it does not have is left empty and told to
the recruiter. The text, and any fee in it, is never logged.
"""

from __future__ import annotations

import logging
import re
from typing import TYPE_CHECKING

from ..contracts import CompanyReadTermsJob, CompanyTermsReadJob, JobKind
from ..cvstudio import answer_json
from ..download import DownloadError, FileTooLargeError, GiveUpError
from ..providers import Completion, CutOffError, Provider, ProviderError
from ..queue import FollowUp
from .benefits_text import plain_of
from .terms_answer import Read, reading
from .terms_prompt import SYSTEM, prompt

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py
MAX_ANSWER_TOKENS = 3000
MAX_CHARS = 48000  # about 15 pages: more than a fee agreement with its conditions
EDGES = 6000  # of a longer one, always read: its start (the parties, the date) and its end (signatures)

AI_OFF = "The AI is switched off in the AI worker, so Bola cannot read terms of business."
NOT_JSON = "Bola could not make sense of the AI's answer. Try again."
TOO_LARGE = "The file is too large for Bola to read."
GONE = "Bola could not get the file to read. Drop the file again, or paste the text."
COULD_NOT = "Bola could not read these terms. Try again, or paste the text."
FROM_PICTURE = (
    "This was read from a picture or a scan, where a figure can be misread: compare each one with it"
)
TOO_LONG = (
    "The file is longer than Bola reads at once: it read the parts that say most about fees and conditions"
)
_TERMS = re.compile(
    r"%|per\s?cent|\b(?:fees?|rate|salary|remuneration|guarantee|replace\w*|refund\w*|rebate|invoice\w*|payment|"
    r"payable|days|months?|sign(?:ed|ature)|exclusiv\w*|yuran|kadar|gaji|jaminan|bayaran|hari|bulan)\b",
    re.IGNORECASE,
)


def shortened(text: str) -> tuple[str, bool]:
    """The text as the AI is given it, and whether some of it was left out: of a very long file, its
    start, its end and the paragraphs that say most about fees and conditions, in their order."""
    if len(text) <= MAX_CHARS:
        return text, False
    start, middle, end = text[:EDGES], text[EDGES:-EDGES], text[-EDGES:]
    pieces = [middle[i : i + 1200] for i in range(0, len(middle), 1200)]
    room = (MAX_CHARS - 2 * EDGES) // 1200
    telling = sorted(range(len(pieces)), key=lambda i: (-len(_TERMS.findall(pieces[i])), i))[:room]
    return "".join([start, *(pieces[i] for i in sorted(telling)), end]), True


class _Asked:
    """The AI asked for the terms, once more when its answer is no JSON; what each call cost is counted."""

    def __init__(self, ai: Provider, deps: Deps) -> None:
        self.ai, self.deps = ai, deps
        self.model: str | None = None
        self.input_tokens = 0
        self.output_tokens = 0

    def _spent(self, done: Completion) -> None:
        self.model = done.model
        self.input_tokens += done.input_tokens
        self.output_tokens += done.output_tokens

    def answer(self, user: str) -> dict[str, object] | None:
        for _ in range(2):
            self.deps.keep_alive()  # each call may take its whole time: the job is still this worker's
            try:
                done = self.ai.complete(SYSTEM, user, max_tokens=MAX_ANSWER_TOKENS)
            except CutOffError as exc:
                self._spent(exc.done)
                raise
            self._spent(done)
            if done.cut_off:
                raise CutOffError(done)
            found = answer_json(done.text, "rates", "currency", "signedOn", "notes")
            if found is not None:
                return found
        return None


def run(payload: CompanyReadTermsJob, deps: Deps) -> list[FollowUp]:
    read = Read()
    error: str | None = None
    asked: _Asked | None = None
    try:
        plain = plain_of(
            payload.contentType,
            deps.download(payload.downloadUrl, deps.max_download_bytes),
            deps.ocr,
            deps.limits,
        )
        ai = deps.provider(payload.ai, long=True) if plain.error is None else None
        if plain.error is not None:
            error = plain.error
        elif ai is None:
            error = AI_OFF
        else:
            text, cut = shortened(plain.text)
            asked = _Asked(ai, deps)
            answer = asked.answer(prompt(payload.companyName, text))
            if answer is None:
                error = NOT_JSON
            else:
                read = reading(answer, plain.text)
                notes = [FROM_PICTURE] * plain.pictured + [TOO_LONG] * cut + plain.warnings
                read.checks = [*notes, *read.checks]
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
            "terms reading failed", extra={"reading_id": payload.readingId.root, "error": type(exc).__name__}
        )
        read, error = Read(), COULD_NOT
    # Counts only: never the text or what it says.
    log.info(
        "terms read",
        extra={
            "reading_id": payload.readingId.root,
            "ok": error is None,
            "rates": len(read.tiers),
            "checks": len(read.checks),
        },
    )
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.company_terms_read,
            payload=CompanyTermsReadJob.model_validate(
                {
                    "readingId": payload.readingId.root,
                    "status": "failed" if error else "done",
                    "error": error,
                    "tiers": read.tiers,
                    "salaryCurrency": read.currency,
                    "signedOn": read.signed,
                    "notes": read.notes,
                    "checkThese": read.checks,
                    "model": asked.model if asked else None,
                    "inputTokens": asked.input_tokens if asked else 0,
                    "outputTokens": asked.output_tokens if asked else 0,
                }
            ),
        )
    ]
