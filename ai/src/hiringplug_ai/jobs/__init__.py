"""Handlers for jobs on the `ai` queue: one module per job kind.

A handler receives the job's payload (already validated against the
contract) and returns the follow-up jobs to queue, typically a result job for
the Go worker. Returning instead of writing keeps handlers free of database
code and easy to test.
"""

from __future__ import annotations

import dataclasses
import math
import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel

from ..allowance import refuse_if_reached
from ..contracts import (
    AiAccess,
    AiAttemptSpentJob,
    AiProviderCheckJob,
    AiProviderReportedJob,
    AssistantAskJob,
    AssistantEmailJob,
    CallOutcomeSuggestJob,
    CallOutcomeTrainJob,
    CallSummaryWriteJob,
    ClaimReadReceiptJob,
    CompanionSuggestFixJob,
    CompanyIndustryJob,
    CompanyReadBenefitsJob,
    CompanyReadTermsJob,
    ContactReadLinkedinJob,
    CvFindContactsJob,
    CvFormatStudioJob,
    CvReaderFeaturesJob,
    CvReaderFitJob,
    CvRenderStudioJob,
    DictationSortJob,
    DictationTranscribeJob,
    DictationWhisperJob,
    DocumentExtractTextJob,
    DocumentParseCvJob,
    DocumentRecheckCvJob,
    DocumentRenderPdfJob,
    InterviewPrepWriteJob,
    JdBlindJob,
    JdRenderPdfJob,
    JobadderCvExtractJob,
    JobadderCvReadJob,
    JobKind,
    JobReadJdJob,
    LeadTitlesSuggestJob,
    MatchScoreJob,
    MeaningReadCandidatesJob,
    MeaningReadQueryJob,
    OutlookAttachmentRenderPdfJob,
    TalentRankJob,
    TalentWriteSearchJob,
)
from ..dictation.engine import Engine as DictationEngine
from ..dictation.parakeet import FastReader
from ..extraction import Limits, OcrEngine
from ..meaning.model import MeaningModel
from ..paid_switch import PAID_PAUSED, PaidAIPausedError
from ..providers import Completion, CutOffError, Provider, ProviderError, ProviderTimeoutError
from ..providers.stream import OnText, complete_streaming
from ..queue import FollowUp
from . import (
    ai_check,
    assistant_ask,
    assistant_email,
    blind_jd,
    call_outcome,
    call_summary,
    companion_fix,
    company_industry,
    dictation_answer,
    dictation_sort,
    dictation_transcribe,
    dictation_whisper,
    extract_text,
    find_contacts,
    format_studio,
    interview_prep,
    jobadder_cv,
    lead_titles,
    learn_cv_reader,
    match_score,
    meaning_read,
    parse_cv,
    read_benefits,
    read_jd,
    read_linkedin,
    read_receipt,
    read_terms,
    recheck_cv,
    render_attachment_pdf,
    render_jd_pdf,
    render_pdf,
    render_studio,
    talent_rank,
    talent_write_search,
)


def estimate_tokens(text: str) -> int:
    """A prompt's tokens, estimated locally (about four characters a token
    in English and Malay; rounded up): what a call that timed out is
    counted at, when the provider never said."""
    return math.ceil(len(text) / 4)


@dataclass
class ProviderLog:
    """What the AI provider did on a job's calls. The worker tells the app the
    last one (it answered, or why not), so people see a notice when the AI is
    down instead of wondering why nothing happens."""

    provider: str = ""
    ok: bool | None = None  # None: the job did not call the provider
    error: str | None = None  # safe to show (a ProviderError's text)
    # What this attempt's calls spent: told to the app when the attempt
    # fails or loses its lease, since the provider charged them
    # (ai.attempt_spent). A call that timed out may have run: its prompt
    # counts, estimated (estimate_tokens).
    input_tokens: int = 0
    output_tokens: int = 0
    # This attempt's own id: the app counts each attempt once, even one of a
    # job tried again from attempt 1 (Settings > System).
    attempt_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    # A call's notes are asked for by several questions at once, each on a thread of its own.
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def note(self, provider: str, error: str | None) -> None:
        with self._lock:
            self.provider, self.ok, self.error = provider, error is None, error

    def spent(self, done: Completion) -> None:
        self._count(max(done.input_tokens, 0), max(done.output_tokens, 0))

    def _count(self, input_tokens: int, output_tokens: int) -> None:
        with self._lock:
            self.input_tokens += input_tokens
            self.output_tokens += output_tokens

    def timed_out(self, system: str, user: str) -> None:
        """A call that timed out: the provider may have read the prompt (and
        billed it) though no answer came, so at least its input counts."""
        self._count(estimate_tokens(system) + estimate_tokens(user), 0)

    def spent_report(self, job_id: str, job_kind: str, attempt: int) -> FollowUp | None:
        """A failed attempt's spend for the app to record, or None when it spent nothing."""
        if self.input_tokens + self.output_tokens == 0:
            return None
        return FollowUp(
            queue="core",  # checked against the contract by tests/test_contract_wiring.py
            kind=JobKind.ai_attempt_spent,
            payload=AiAttemptSpentJob(
                jobId=job_id,
                jobKind=job_kind,
                attempt=min(max(attempt, 1), 100),
                attemptId=self.attempt_id,
                inputTokens=self.input_tokens,
                outputTokens=self.output_tokens,
            ),
        )

    def report(self) -> FollowUp | None:
        """The job telling the app, or None when the provider was not called."""
        if self.ok is None:
            return None
        return FollowUp(
            queue="core",  # checked against the contract by tests/test_contract_wiring.py
            kind=JobKind.aiprovider_reported,
            payload=AiProviderReportedJob(
                provider=self.provider,
                ok=self.ok,
                error=(self.error or "")[:500] or None,
                at=datetime.now(UTC),
            ),
        )


class ReportGate:
    """Which provider outcomes are worth telling the app: a change (it failed,
    or answered again), and otherwise at most once a minute while it fails
    (keeping the notice up) and once every ten minutes while it answers. A big
    import makes thousands of AI calls: without this, each would queue a job
    and update the same row. Shared by the worker's slots (threads)."""

    STILL_FAILING_EVERY = 60.0
    STILL_ANSWERING_EVERY = 600.0

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._last: dict[str, tuple[str, bool, float]] = {}
        self._lock = threading.Lock()

    def should(self, tenant_id: str, provider: str, ok: bool) -> bool:
        now = self._clock()
        with self._lock:
            prev = self._last.get(tenant_id)
            if prev is not None and prev[0] == provider and prev[1] == ok:
                every = self.STILL_ANSWERING_EVERY if ok else self.STILL_FAILING_EVERY
                if now - prev[2] < every:
                    return False
            self._last[tenant_id] = (provider, ok, now)
            return True

    def forget(self, tenant_id: str) -> None:
        """After a check of a key: its answer may have put the app's notice up
        or down, which this gate did not see. The next AI job's outcome is
        told whatever it is, so a notice never outlasts an AI that answers."""
        with self._lock:
            self._last.pop(tenant_id, None)


@dataclass(frozen=True)
class _Watched:
    """A provider whose every call is noted in the job's ProviderLog."""

    inner: Provider
    name: str
    log: ProviderLog

    def _failed(self, exc: ProviderError, system: str, user: str) -> None:
        if isinstance(exc, CutOffError):  # it answered, too long, and charged for all of it
            self.log.note(self.name, None)
            self.log.spent(exc.done)
            return
        if isinstance(exc, ProviderTimeoutError):
            self.log.timed_out(system, user)
        self.log.note(self.name, str(exc))

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        try:
            done = self.inner.complete(system, user, max_tokens=max_tokens)
        except ProviderError as exc:
            self._failed(exc, system, user)
            raise
        self.log.note(self.name, None)
        self.log.spent(done)
        return done

    def stream(self, system: str, user: str, *, max_tokens: int, on_text: OnText) -> Completion:
        try:
            done = complete_streaming(self.inner, system, user, max_tokens=max_tokens, on_text=on_text)
        except ProviderError as exc:
            self._failed(exc, system, user)
            raise
        self.log.note(self.name, None)
        self.log.spent(done)
        return done


@dataclass(frozen=True)
class _Paid:
    """A provider that asks the server's paid-AI switch and the company's
    allowance before every call (both cached for seconds), so a job of many
    calls (ranking a long list, a batch) stops within seconds of a pause or
    a limit reached, not at its end. Outermost: a refused call never reaches
    _Watched (never an outage)."""

    inner: Provider
    paused: Callable[[], bool]
    reached: Callable[[], str | None] = lambda: None

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        if self.paused():
            raise PaidAIPausedError(PAID_PAUSED)
        refuse_if_reached(self.reached())
        return self.inner.complete(system, user, max_tokens=max_tokens)

    def stream(self, system: str, user: str, *, max_tokens: int, on_text: OnText) -> Completion:
        if self.paused():
            raise PaidAIPausedError(PAID_PAUSED)
        refuse_if_reached(self.reached())
        return complete_streaming(self.inner, system, user, max_tokens=max_tokens, on_text=on_text)


@dataclass(frozen=True)
class Deps:
    """What handlers may use; tests pass fakes."""

    download: Callable[[str, int], bytes]
    ocr: OcrEngine | None
    limits: Limits
    max_download_bytes: int
    ai: Provider | None = None  # the server's own provider (HP_AI_*); None: off
    # Builds the provider a company chose in Settings (opens its sealed key).
    connect: Callable[[AiAccess], Provider] | None = None
    # How long one long AI answer may take (HP_AI_LONG_TIMEOUT_SECONDS).
    long_timeout_seconds: float | None = None
    # The seconds this job has for all it asks the provider, the waits for a
    # busy one too (the lane sets it per job, instead of the above: lane.py).
    within: float | None = None
    # Keeps this job's claim before a long step (the worker sets it per job);
    # raises LeaseLostError when another worker took the job.
    keep_alive: Callable[[], None] = lambda: None
    # How often a recording's reading asks for that (seconds).
    renew_every: float = dictation_answer.KEEP_ALIVE_SECONDS
    # Where this job's provider calls are noted (the worker sets it per job).
    log: ProviderLog | None = None
    # Queues a job for Go at once, while this one goes on (the worker sets it
    # per job: best effort, as queue.enqueue): part of an answer (1.243.0).
    tell: Callable[[FollowUp], None] = lambda follow_up: None
    # Search by meaning's model (loaded on first use); None when not installed.
    meaning: Callable[[], MeaningModel | None] = lambda: None
    # Dictation's speech model (loaded on first use); None when not installed.
    dictation: Callable[[], DictationEngine | None] = lambda: None
    # Whether that one is in another program (the reader of recorded calls has
    # none of its own): what is unsure is handed on to it, whether it is ready or not.
    whisper_elsewhere: bool = False
    # Its fast English reader; None when it is off, not installed or elsewhere.
    parakeet: Callable[[], FastReader | None] = lambda: None
    # Whether the server's paid AI is paused (paid_switch.PaidSwitch.paused).
    paid_paused: Callable[[], bool] = lambda: False
    # Which of a company's AI limits is reached for a feature
    # (allowance.Allowance.reached; None: the AI may be asked), and, set by
    # the worker per job, that of this job's company and feature.
    allowance_of: Callable[[str, str], str | None] = lambda tenant, feature: None
    allowance: Callable[[], str | None] = lambda: None
    # Takes tokens from the budget the AI was given for the archive's CVs
    # (cv_budget.CvBudget.take), and, set by the worker per job, that of this
    # job's company: person, run key, tokens. False: the rules alone read.
    cv_budget_of: Callable[[str, str, str, int], bool] = lambda tenant, person, run, tokens: False
    cv_budget: Callable[[str, str, int], bool] = lambda person, run, tokens: False

    def _chosen(self, access: AiAccess | None) -> Provider | None:
        if access is None:
            return self.ai
        if self.connect is None:
            raise ProviderError("the AI worker cannot open saved AI keys (HP_AI_KEYS_SECRET is not set)")
        return self.connect(access)

    def provider(self, access: AiAccess | None, *, long: bool = False) -> Provider | None:
        """The provider a job was queued for: the company's choice, or the
        server's own when it chose none; `long` for answers that take minutes
        (a whole CV as JSON). Raises ProviderError when the company's key
        cannot be opened."""
        name = access.provider.value if access is not None else "server"
        if (access is not None or self.ai is not None) and self.paid_paused():
            # Not the provider's failure: never reported as an outage.
            raise PaidAIPausedError(PAID_PAUSED)
        if access is not None or self.ai is not None:
            refuse_if_reached(self.allowance())
        try:
            chosen = self._chosen(access)
        except ProviderError as exc:
            if self.log is not None:
                self.log.note(name, str(exc))
            raise
        if self.within and dataclasses.is_dataclass(chosen) and hasattr(chosen, "until"):
            until = time.monotonic() + self.within
            chosen = dataclasses.replace(chosen, timeout_seconds=self.within, until=until)
        elif (
            long
            and self.long_timeout_seconds
            and dataclasses.is_dataclass(chosen)
            and hasattr(chosen, "timeout_seconds")
        ):
            chosen = dataclasses.replace(chosen, timeout_seconds=self.long_timeout_seconds)
        if chosen is None:
            return None
        if self.log is not None:
            chosen = _Watched(chosen, name, self.log)
        return _Paid(chosen, self.paid_paused, self.allowance)


@dataclass(frozen=True)
class Handler:
    payload_model: type[BaseModel]
    run: Callable[[Any, Deps], list[FollowUp]]


HANDLERS: dict[JobKind, Handler] = {
    JobKind.document_extract_text: Handler(DocumentExtractTextJob, extract_text.run),
    JobKind.document_parse_cv: Handler(DocumentParseCvJob, parse_cv.run),
    JobKind.document_recheck_cv: Handler(DocumentRecheckCvJob, recheck_cv.run),
    JobKind.document_render_pdf: Handler(DocumentRenderPdfJob, render_pdf.run),
    JobKind.jd_render_pdf: Handler(JdRenderPdfJob, render_jd_pdf.run),
    JobKind.email_attachment_render_pdf: Handler(OutlookAttachmentRenderPdfJob, render_attachment_pdf.run),
    JobKind.assistant_ask: Handler(AssistantAskJob, assistant_ask.run),
    JobKind.assistant_email: Handler(AssistantEmailJob, assistant_email.run),
    JobKind.match_score: Handler(MatchScoreJob, match_score.run),
    JobKind.talent_rank: Handler(TalentRankJob, talent_rank.run),
    JobKind.jd_blind: Handler(JdBlindJob, blind_jd.run),
    JobKind.job_read_jd: Handler(JobReadJdJob, read_jd.run),
    JobKind.aiprovider_check: Handler(AiProviderCheckJob, ai_check.run),
    JobKind.contact_read_linkedin: Handler(ContactReadLinkedinJob, read_linkedin.run),
    JobKind.cv_format_studio: Handler(CvFormatStudioJob, format_studio.run),
    JobKind.cv_render_studio: Handler(CvRenderStudioJob, render_studio.run),
    JobKind.cv_find_contacts: Handler(CvFindContactsJob, find_contacts.run),
    JobKind.company_industry: Handler(CompanyIndustryJob, company_industry.run),
    JobKind.company_read_benefits: Handler(CompanyReadBenefitsJob, read_benefits.run),
    JobKind.company_read_terms: Handler(CompanyReadTermsJob, read_terms.run),
    JobKind.claim_read_receipt: Handler(ClaimReadReceiptJob, read_receipt.run),
    JobKind.interview_prep_write: Handler(InterviewPrepWriteJob, interview_prep.run),
    JobKind.meaning_read_candidates: Handler(MeaningReadCandidatesJob, meaning_read.run_candidates),
    JobKind.meaning_read_query: Handler(MeaningReadQueryJob, meaning_read.run_query),
    JobKind.dictation_transcribe: Handler(DictationTranscribeJob, dictation_transcribe.run),
    JobKind.dictation_whisper: Handler(DictationWhisperJob, dictation_whisper.run),
    JobKind.dictation_sort: Handler(DictationSortJob, dictation_sort.run),
    JobKind.talent_write_search: Handler(TalentWriteSearchJob, talent_write_search.run),
    JobKind.lead_titles_suggest: Handler(LeadTitlesSuggestJob, lead_titles.run),
    JobKind.call_outcome_suggest: Handler(CallOutcomeSuggestJob, call_outcome.run_suggest),
    JobKind.call_outcome_train: Handler(CallOutcomeTrainJob, call_outcome.run_train),
    JobKind.call_summary_write: Handler(CallSummaryWriteJob, call_summary.run),
    JobKind.companion_suggest_fix: Handler(CompanionSuggestFixJob, companion_fix.run),
    JobKind.cv_reader_features: Handler(CvReaderFeaturesJob, learn_cv_reader.run_features),
    JobKind.cv_reader_fit: Handler(CvReaderFitJob, learn_cv_reader.run_fit),
    JobKind.jobadder_cv_extract: Handler(JobadderCvExtractJob, jobadder_cv.run_extract),
    JobKind.jobadder_cv_read: Handler(JobadderCvReadJob, jobadder_cv.run_read),
}

# The jobs the worker's own meaning slot takes (searches first: a recruiter
# waits on them; then a call's outcome, read while it is saved), so they never
# wait behind a long AI call on the other slots. Learning call outcomes takes
# a minute or two: it runs on the other slots, never holding up a search.
MEANING_KINDS = (JobKind.meaning_read_query, JobKind.call_outcome_suggest, JobKind.meaning_read_candidates)

# The jobs the worker's lane takes (lane.py), many at once: someone waits for
# each on the page, and it does little but wait for the AI provider.
WAITED_KINDS = (
    JobKind.dictation_sort,
    JobKind.call_summary_write,
    JobKind.assistant_ask,
    JobKind.assistant_email,
)

# The jobs the worker's own dictation slots take: someone waits for their
# words, so a recording never waits behind CV formatting on the other slots.
# What the fast English reader hands on is Whisper's own, in slots of its own.
WHISPER_KINDS = (JobKind.dictation_whisper,)
DICTATION_KINDS = (JobKind.dictation_transcribe, *WHISPER_KINDS)
