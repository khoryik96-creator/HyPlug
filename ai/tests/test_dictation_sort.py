"""dictation.sort: a call's notes (numbers already placeholders) sorted into
its sections by the AI, in the recruiter's words."""

from __future__ import annotations

from dataclasses import dataclass, field

from hiringplug_ai.contracts import DictationSortedJob, DictationSortJob, JobKind
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, dictation_sort
from hiringplug_ai.providers import Completion, ProviderError

SORT = "dso_01jbz6w0m0k8q9x2r3s4t5v6w7"
NOTES = (
    "Wants to leave as no growth. Looking for regional exposure. "
    "Current RM ⟨1⟩, expects ⟨2⟩k. Notice ⟨3⟩ month. Has a cat."
)


def job() -> DictationSortJob:
    return DictationSortJob.model_validate(
        {
            "sortId": SORT,
            "text": NOTES,
            "sections": [
                {"key": "rfl", "label": "RFL"},
                {"key": "lf", "label": "LF"},
                {"key": "current_salary", "label": "Current salary"},
                {"key": "expected_salary", "label": "Expected salary"},
                {"key": "np", "label": "NP"},
            ],
        }
    )


@dataclass
class FakeProvider:
    reply: Completion | ProviderError
    calls: list[tuple[str, str]] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append((system, user))
        if isinstance(self.reply, ProviderError):
            raise self.reply
        return self.reply


def deps(ai: FakeProvider | None) -> Deps:
    return Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)


def answer(follow: list) -> DictationSortedJob:  # type: ignore[type-arg]
    (f,) = follow
    assert f.queue == "core"
    assert f.kind == JobKind.dictation_sorted
    assert isinstance(f.payload, DictationSortedJob)
    return f.payload


def test_the_notes_are_sorted_into_the_sections_asked_for() -> None:
    reply = (
        '```json\n{"sections": {"rfl": "Wants to leave as no growth.", '
        '"lf": "Looking for regional exposure.", '
        '"current_salary": "Current RM ⟨1⟩", "expected_salary": "expects ⟨2⟩k.", '
        '"np": "Notice ⟨3⟩ month.", '
        '"made_up": "x", "es": ""}, "other": "Has a cat."}\n```'
    )
    ai = FakeProvider(Completion(text=reply, model="deepseek-chat", input_tokens=300, output_tokens=90))
    got = answer(dictation_sort.run(job(), deps(ai)))
    assert [(s.key, s.text) for s in got.sections] == [
        ("rfl", "Wants to leave as no growth."),
        ("lf", "Looking for regional exposure."),
        ("current_salary", "Current RM ⟨1⟩"),
        ("expected_salary", "expects ⟨2⟩k."),
        ("np", "Notice ⟨3⟩ month."),
    ], "only the sections asked for"
    assert got.other == "Has a cat."
    assert (got.error, got.model, got.inputTokens, got.outputTokens) == (None, "deepseek-chat", 300, 90)
    system, user = ai.calls[0]
    assert "push factor" in system
    assert "pull factor" in system
    assert "never add, summarise, reword or translate" in system
    assert "- rfl: RFL" in user
    assert NOTES in user
    assert "⟨1⟩" in user, "the numbers were placeholders before the notes were queued"


def test_an_unreadable_answer_or_a_failure_says_why_and_counts_its_tokens() -> None:
    ai = FakeProvider(
        Completion(text="Sure! Here are the notes.", model="m", input_tokens=50, output_tokens=8)
    )
    got = answer(dictation_sort.run(job(), deps(ai)))
    assert got.error == "The AI's answer could not be read: the notes stay as spoken."
    assert (got.inputTokens, got.outputTokens) == (50, 8), "the provider charged them"
    assert got.sections == []

    down = answer(dictation_sort.run(job(), deps(FakeProvider(ProviderError("the AI provider is down")))))
    assert down.error == "the AI provider is down"

    off = answer(dictation_sort.run(job(), deps(None)))
    assert off.error is not None
    assert "switched off" in off.error
