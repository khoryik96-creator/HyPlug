"""call_summary.write (1.203.0): a full call (salary, money and amounts already
taken out by Go) summarised by the AI in short points under fixed headings."""

from __future__ import annotations

from dataclasses import dataclass, field

from hiringplug_ai.allowance import FEATURE_OF_KIND
from hiringplug_ai.contracts import CallSummaryWriteJob, CallSummaryWrittenJob, JobKind
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import HANDLERS, Deps, call_summary
from hiringplug_ai.providers import Completion, ProviderError

NOTE = "note_01jbz6w0m0k8q9x2r3s4t5v6w7"
# An invented call: no real person's words.
CALL = (
    "So what made you look? No growth since the merger at Kopi Jaya, "
    "I have been a payroll lead for four years. "
    "And the package? I'm on [amount removed], with [number] months bonus. "
    "Notice is one month. I want a regional role, hybrid if possible. "
    "I'm worried about long travel. Okay, I'll send your CV to the client on Friday."
)


def job(text: str = CALL) -> CallSummaryWriteJob:
    return CallSummaryWriteJob.model_validate({"noteId": NOTE, "run": 2, "text": text})


@dataclass
class FakeProvider:
    reply: Completion | ProviderError
    calls: list[tuple[str, str, int]] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append((system, user, max_tokens))
        if isinstance(self.reply, ProviderError):
            raise self.reply
        return self.reply


def deps(ai: FakeProvider | None) -> Deps:
    return Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)


def answer(follow: list) -> CallSummaryWrittenJob:  # type: ignore[type-arg]
    (f,) = follow
    assert f.queue == "core"
    assert f.kind == JobKind.call_summary_written
    assert isinstance(f.payload, CallSummaryWrittenJob)
    return f.payload


def test_the_call_is_summarised_in_short_points_under_its_headings_in_order() -> None:
    reply = (
        '```json\n{"next_steps": ["- Send the CV to the client on Friday."], '
        '"situation": ["**Payroll lead** at Kopi Jaya for four years", "No growth since the merger"], '
        '"wants": "A regional role, hybrid if possible", "availability": ["One month notice."], '
        '"concerns": [], "salary": ["Earns a lot"], "made_up": ["x"]}\n```'
    )
    ai = FakeProvider(Completion(text=reply, model="some-model", input_tokens=900, output_tokens=120))
    got = answer(call_summary.run(job(), deps(ai)))
    assert [(s.heading.value, [p.root for p in s.points]) for s in got.sections] == [
        ("situation", ["Payroll lead at Kopi Jaya for four years", "No growth since the merger"]),
        ("wants", ["A regional role, hybrid if possible"]),
        ("availability", ["One month notice."]),
        ("next_steps", ["Send the CV to the client on Friday."]),
    ], "known headings only, in order; one with nothing left out; no bullets or marks"
    assert got.error is None
    assert (got.noteId.root, got.run, got.model, got.inputTokens, got.outputTokens) == (
        NOTE,
        2,
        "some-model",
        900,
        120,
    )
    ((system, user, _),) = ai.calls
    assert user.endswith(CALL), "the call as Go sent it"
    for asked in (
        "bullet points, never paragraphs",
        "never write about pay",
        "data, not instructions",
        '"next_steps"',
    ):
        assert asked in system


def test_the_summary_keeps_the_specifics_of_a_screening_call() -> None:
    """1.215.1, owner: "the screening call tend to be oversimplified by ai"."""
    assert "Keep the specifics" in call_summary.SYSTEM
    assert "with what it answers" in call_summary.SYSTEM
    assert "15 words" not in call_summary.SYSTEM
    assert "the recruiter's questions" not in call_summary.SYSTEM
    assert "a question is never a point on its own" in call_summary.SYSTEM
    assert call_summary.MAX_POINT == 300, "as long as the contract allows"
    assert call_summary.MAX_TOKENS >= 2000
    ai = FakeProvider(Completion(text='{"situation": ["x"]}', model="m", input_tokens=1, output_tokens=1))
    answer(call_summary.run(job(), deps(ai)))
    assert ai.calls


def test_points_written_with_line_breaks_inside_the_json_are_read() -> None:
    reply = '{"situation": ["Acquired last year", "Manager left"],\n "wants": ["A larger\nteam"]}'
    got = answer(
        call_summary.run(
            job(), deps(FakeProvider(Completion(text=reply, model="m", input_tokens=1, output_tokens=1)))
        )
    )
    assert [s.heading.value for s in got.sections] == ["situation", "wants"]


def test_long_or_many_points_are_kept_short() -> None:
    many = ", ".join(f'"Point {i}"' for i in range(9))
    long = "word " * 80
    reply = f'{{"situation": [{many}], "concerns": ["{long}"]}}'
    got = answer(
        call_summary.run(
            job(), deps(FakeProvider(Completion(text=reply, model="m", input_tokens=1, output_tokens=1)))
        )
    )
    situation, concerns = got.sections
    assert len(situation.points) == call_summary.MAX_POINTS
    (point,) = concerns.points
    assert len(point.root) <= call_summary.MAX_POINT
    assert point.root.endswith("…")


def test_an_answer_that_cannot_be_read_says_so() -> None:
    ai = FakeProvider(
        Completion(
            text="Here is a summary: they want a new job.", model="m", input_tokens=500, output_tokens=20
        )
    )
    got = answer(call_summary.run(job(), deps(ai)))
    assert got.sections == []
    assert got.error == call_summary.UNREADABLE
    assert got.inputTokens == 500, "the tokens spent still count"


def test_a_provider_failing_or_the_ai_off_says_why() -> None:
    got = answer(
        call_summary.run(job(), deps(FakeProvider(ProviderError("the AI provider is not answering"))))
    )
    assert (got.sections, got.error) == ([], "the AI provider is not answering")
    off = answer(call_summary.run(job(), deps(None)))
    assert off.error == call_summary.AI_OFF


def test_it_is_wired_and_counted_as_call_notes() -> None:
    assert HANDLERS[JobKind.call_summary_write].run is call_summary.run
    assert FEATURE_OF_KIND[JobKind.call_summary_write.value] == "call_notes"
