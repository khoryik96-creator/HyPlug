"""A failed attempt's AI use is counted: the provider charged what it answered."""

from __future__ import annotations

import pytest

from hiringplug_ai.contracts import AiAttemptSpentJob, AiProviderCheckJob, JobKind
from hiringplug_ai.jobs import HANDLERS, Deps, ProviderLog, ReportGate
from hiringplug_ai.jobs import Handler as JobHandler
from hiringplug_ai.providers import Completion, CutOffError, ProviderTimeoutError
from hiringplug_ai.queue import ClaimedJob, FollowUp, LeaseLostError
from hiringplug_ai.worker import process

from .test_ai_providers import Fake, RecordingQueue, ai_job, deps

SPENT = Completion(text="not what was asked for", model="m", input_tokens=1200, output_tokens=300)


@pytest.fixture
def answered_then_failed(monkeypatch: pytest.MonkeyPatch) -> None:
    """An AI job whose provider answers twice, then whose reply cannot be used."""

    def run(payload: AiProviderCheckJob, deps: Deps) -> list[FollowUp]:
        ai = deps.provider(payload.access)
        assert ai is not None
        ai.complete("s", "u", max_tokens=1)
        ai.complete("s", "u again", max_tokens=1)
        raise ValueError("the reply could not be read")

    monkeypatch.setitem(HANDLERS, JobKind.aiprovider_check, JobHandler(AiProviderCheckJob, run))


def spent(f: FollowUp) -> AiAttemptSpentJob:
    assert (f.queue, f.kind) == ("core", JobKind.ai_attempt_spent)
    return AiAttemptSpentJob.model_validate(f.payload.model_dump(mode="json"))


@pytest.mark.usefixtures("answered_then_failed")
def test_an_attempt_that_failed_after_the_ai_answered_tells_what_it_spent() -> None:
    queue = RecordingQueue()
    job = ai_job()
    process(queue, job, deps(company=Fake(SPENT)), gate=ReportGate())  # type: ignore[arg-type]
    assert queue.completed == []
    assert len(queue.failed) == 1, "the job is retried"
    reports = [spent(f) for f in queue.enqueued if f.kind == JobKind.ai_attempt_spent]
    assert len(reports) == 1
    r = reports[0]
    assert (r.jobId, r.jobKind, r.attempt) == (job.id, job.kind, job.attempts)
    assert (r.inputTokens, r.outputTokens) == (2400, 600), "both calls of the attempt"


def test_an_attempt_that_spent_nothing_tells_nothing() -> None:
    assert ProviderLog().spent_report("job_1", "aiprovider.check", 1) is None


# From the review of 1.62.0: the app counted an attempt by its job and
# number, and a job tried again in Settings > System starts at attempt 1
# again: its spend was dropped as already counted. Each attempt has its own id.
@pytest.mark.usefixtures("answered_then_failed")
def test_each_attempt_has_its_own_id() -> None:
    queue = RecordingQueue()
    for _ in range(2):  # the same job, attempt 1 both times (tried again from the start)
        process(queue, ai_job(), deps(company=Fake(SPENT)), gate=ReportGate())  # type: ignore[arg-type]
    ids = [spent(f).attemptId for f in queue.enqueued if f.kind == JobKind.ai_attempt_spent]
    assert len(ids) == 2
    assert ids[0]
    assert ids[1]
    assert ids[0] != ids[1]


class LosingQueue(RecordingQueue):
    """Another worker took the job: completing it rolls back its results."""

    def complete(self, job: ClaimedJob, follow_ups: list[FollowUp]) -> None:
        raise LeaseLostError(job.id)


# From the review of 1.62.0: an attempt whose lease ran out had its result,
# and the use it carried, rolled back, and told nothing: the provider's
# charge was never counted. It is told on its own.
def test_an_attempt_that_lost_its_lease_tells_what_it_spent(monkeypatch: pytest.MonkeyPatch) -> None:
    def run(payload: AiProviderCheckJob, deps: Deps) -> list[FollowUp]:
        ai = deps.provider(payload.access)
        assert ai is not None
        ai.complete("s", "u", max_tokens=1)
        return []

    monkeypatch.setitem(HANDLERS, JobKind.aiprovider_check, JobHandler(AiProviderCheckJob, run))
    queue = LosingQueue()
    process(queue, ai_job(), deps(company=Fake(SPENT)), gate=ReportGate())  # type: ignore[arg-type]
    assert queue.failed == [], "not a failure: another worker owns the job"
    [r] = [spent(f) for f in queue.enqueued if f.kind == JobKind.ai_attempt_spent]
    assert (r.inputTokens, r.outputTokens) == (1200, 300)


# From the review of 1.62.0: a call that timed out counted nothing, though the
# provider may have run it. Its prompt counts, estimated.
def test_a_call_that_timed_out_counts_its_prompt(monkeypatch: pytest.MonkeyPatch) -> None:
    prompt = "x" * 4000  # about 1,000 tokens

    def run(payload: AiProviderCheckJob, deps: Deps) -> list[FollowUp]:
        ai = deps.provider(payload.access)
        assert ai is not None
        ai.complete("sys!", prompt, max_tokens=1)
        return []

    monkeypatch.setitem(HANDLERS, JobKind.aiprovider_check, JobHandler(AiProviderCheckJob, run))
    queue = RecordingQueue()
    timed_out = Fake(ProviderTimeoutError("the AI provider did not answer in time"))
    process(queue, ai_job(), deps(company=timed_out), gate=ReportGate())  # type: ignore[arg-type]
    assert len(queue.failed) == 1
    [r] = [spent(f) for f in queue.enqueued if f.kind == JobKind.ai_attempt_spent]
    assert (r.inputTokens, r.outputTokens) == (1001, 0), "the prompt's tokens, estimated"


# The dearest answer there is, all its tokens written and billed, was counted as none when it ran past
# the length allowed: the company's allowance did not see it, and the provider was told of as failing.
def test_an_answer_cut_off_counts_what_it_cost_and_is_no_outage(monkeypatch: pytest.MonkeyPatch) -> None:
    def run(payload: AiProviderCheckJob, deps: Deps) -> list[FollowUp]:
        ai = deps.provider(payload.access)
        assert ai is not None
        ai.complete("s", "u", max_tokens=8000)
        return []

    monkeypatch.setitem(HANDLERS, JobKind.aiprovider_check, JobHandler(AiProviderCheckJob, run))
    queue = RecordingQueue()
    cut = Fake(CutOffError(Completion('{"benefits": [', "m", 6000, 8000)))
    process(queue, ai_job(), deps(company=cut), gate=ReportGate())  # type: ignore[arg-type]
    assert len(queue.failed) == 1
    [r] = [spent(f) for f in queue.enqueued if f.kind == JobKind.ai_attempt_spent]
    assert (r.inputTokens, r.outputTokens) == (6000, 8000)
    told = [f for f in queue.enqueued if f.kind == JobKind.aiprovider_reported]
    assert told == [], "it answered: the app is not told that the AI is down"
