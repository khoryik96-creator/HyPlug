"""dictation.sort: a call's notes (numbers already placeholders) sorted into
its sections by the AI, in the recruiter's words."""

from __future__ import annotations

import re
from dataclasses import dataclass, field, replace

from hiringplug_ai.contracts import DictationNotesKind, DictationSortedJob, DictationSortJob, JobKind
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


def figures(asked: str) -> list[str]:
    """What the AI was given for the numbers of the notes, in their order."""
    return re.findall(r"⟨[^⟨⟩]+⟩", asked)


def copied(reply: str, asked: str) -> str:
    """The reply of an AI that copies: ⟨n⟩ in it is what the n-th number was sent as."""
    sent = figures(asked)
    return re.sub(r"⟨(\d+)⟩", lambda m: sent[int(m[1]) - 1], reply)


@dataclass
class FakeProvider:
    reply: Completion | ProviderError
    calls: list[tuple[str, str]] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append((system, user))
        if isinstance(self.reply, ProviderError):
            raise self.reply
        return replace(self.reply, text=copied(self.reply.text, user))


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
    assert got.other == "Has a cat.\nx", "what stood under a name of the AI's own is kept"
    assert (got.error, got.model, got.inputTokens, got.outputTokens) == (None, "deepseek-chat", 300, 90)
    system, user = ai.calls[0]
    assert "push factor" in system
    assert "pull factor" in system
    assert "never add, summarise, reword or translate" in system
    assert "- rfl: RFL" in user
    sent = user.split("Notes:\n")[1]
    assert re.sub(r"⟨[a-z]\d+⟩", "#", sent) == re.sub(r"⟨\d⟩", "#", NOTES), "a code for each number"
    assert not re.search(r"⟨\d", user), "nothing the AI could go on counting"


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


@dataclass
class TimedProvider:
    """A provider with a timeout, as the real ones have (it notes what it was given)."""

    reply: Completion
    timeout_seconds: float = 90.0
    calls: list[tuple[str, int, float]] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append((system, max_tokens, self.timeout_seconds))
        return self.reply


def test_a_recorded_call_is_noted_with_time_to_answer() -> None:
    call = (
        "Hi, thanks for taking the call, how was your weekend? Good. " * 400
    ) + "No growth since the merger."
    payload = DictationSortJob.model_validate(
        {"sortId": SORT, "text": call, "kind": "call", "sections": [{"key": "rfl", "label": "RFL"}]}
    )
    reply = '{"sections": {"rfl": "No growth since the merger."}, "other": ""}'
    ai = TimedProvider(Completion(text=reply, model="deepseek-chat", input_tokens=9000, output_tokens=40))
    got = answer(
        dictation_sort.run(
            payload,
            Deps(
                download=lambda u, n: b"",
                ocr=None,
                limits=DEFAULT_LIMITS,
                max_download_bytes=1,
                ai=ai,
                long_timeout_seconds=300.0,
            ),
        )
    )
    assert [(s.key, s.text) for s in got.sections] == [("rfl", "No growth since the merger.")]
    assert len(ai.calls) == 3, "a long call's notes are written by several at the same moment"
    for system, max_tokens, timeout in ai.calls:
        assert "full, detailed notes" in system, "a call is noted, not moved word for word"
        assert "small talk" in system
        assert "push factor" in system, "the shorthand still applies"
        assert max_tokens <= 6000, "answered within the long timeout"
        assert max_tokens < len(call) // 2
        assert timeout == 300.0, "a long call may take minutes to answer"


def test_a_screening_call_is_noted_in_full_not_oversimplified() -> None:
    """1.215.1, owner: "the screening call tend to be oversimplified by ai"."""
    call = "We were acquired last year and my manager left. Did you manage a team? Yes, three people. " * 300
    payload = DictationSortJob.model_validate(
        {"sortId": SORT, "text": call, "kind": "call", "sections": [{"key": "rfl", "label": "RFL"}]}
    )
    system, _ = dictation_sort.instructions(payload)
    assert "Keep every specific" in system
    assert "team size" in system
    assert "other interviews and offers" in system
    assert "with what it answers" in system, "a bare 'yes' means nothing without its question"
    assert "Do not merge separate points" in system
    assert "the recruiter's questions" not in system, "the questions give the answers their meaning"
    assert dictation_sort.budget(payload) == 6000, "room for full notes of a long call"
    short = payload.model_copy(update={"text": call[:8000]})
    assert dictation_sort.budget(short) >= 3000, "a shorter call gets room for full notes too"
    assert "⟨a0⟩ people for ⟨a9⟩ years" in system, "the example keeps numbers as codes"
    assert not re.search(r"\b\d+ (people|years)", system), "a bare figure would teach the AI to write its own"
    request = dictation_sort.prompt(payload)
    assert "at most about 8,000 characters" in request, "a screening call's notes are saved in 10,000"
    assert "at most about" not in dictation_sort.prompt(
        payload.model_copy(update={"kind": DictationNotesKind.notes})
    ), "a person's own notes come back whole"


def test_notes_written_one_point_a_line_are_read_with_their_line_breaks() -> None:
    got = dictation_sort.answer_of('{"sections": {"rfl": "- Acquired in ⟨1⟩\n- Manager left"}, "other": ""}')
    assert got["sections"]["rfl"] == "- Acquired in ⟨1⟩\n- Manager left"


def test_a_call_with_a_clients_contact_is_sorted_into_its_own_sections() -> None:
    # A business development call: the sections are the company's own, and the
    # prompts know the other person may be a client's hiring manager or HR.
    payload = DictationSortJob.model_validate(
        {
            "sortId": SORT,
            "text": "They need two finance managers by March and use one other agency today.",
            "kind": "call",
            "sections": [
                {"key": "needs", "label": "Hiring needs"},
                {"key": "how_they_hire", "label": "How they hire now"},
            ],
        }
    )
    reply = (
        '{"sections": {"needs": "Two finance managers by March.", "how_they_hire": "One other agency."}, '
        '"other": ""}'
    )
    ai = TimedProvider(Completion(text=reply, model="deepseek-chat", input_tokens=200, output_tokens=30))
    got = answer(
        dictation_sort.run(
            payload,
            Deps(
                download=lambda u, n: b"",
                ocr=None,
                limits=DEFAULT_LIMITS,
                max_download_bytes=1,
                ai=ai,
                long_timeout_seconds=300.0,
            ),
        )
    )
    assert [s.key for s in got.sections] == ["needs", "how_they_hire"]
    ((system, _, _),) = ai.calls
    assert "client's contact" in system, "a contact's call is not taken for a candidate's"
    assert "fees" in system, "fees are numbers too, kept as codes"
    assert "client's contact" in dictation_sort.SYSTEM


def test_own_notes_are_still_moved_word_for_word() -> None:
    ai = TimedProvider(
        Completion(text='{"sections": {}, "other": "Has a cat."}', model="m", input_tokens=1, output_tokens=1)
    )
    answer(
        dictation_sort.run(
            job().model_copy(update={"text": "Has a cat."}),
            Deps(
                download=lambda u, n: b"",
                ocr=None,
                limits=DEFAULT_LIMITS,
                max_download_bytes=1,
                ai=ai,
                long_timeout_seconds=300.0,
            ),
        )
    )
    ((system, _, timeout),) = ai.calls
    assert "never add, summarise, reword" in system
    assert timeout == 90.0


def test_a_note_said_aloud_is_written_as_notes_without_sections() -> None:
    payload = DictationSortJob.model_validate(
        {
            "sortId": SORT,
            "text": "uh so spoke to siti at acme, they want ⟨1⟩ CVs by friday",
            "kind": "note",
            "sections": [],
        }
    )
    reply = '{"sections": {}, "other": "- Spoke to Siti at Acme.\\n- They want ⟨1⟩ CVs by Friday."}'
    ai = FakeProvider(Completion(text=reply, model="m", input_tokens=10, output_tokens=10))
    got = answer(dictation_sort.run(payload, deps(ai)))
    assert got.sections == []
    assert got.other == "- Spoke to Siti at Acme.\n- They want ⟨1⟩ CVs by Friday."
    ((system, user),) = ai.calls
    assert "clear notes" in system
    assert "with what it answers" in system, (
        "a call recorded into a note keeps what each answer answers (1.215.1)"
    )
    assert "leave out the questions asked" not in system
    assert 'one point a line, each starting with "- "' in system
    assert "Keep every fact, name, date and commitment said" in system
    assert "the recruiter's own open questions and things to do" in system  # a note's questions are kept
    assert "small talk and questions" not in system
    assert "never write a figure yourself" in system
    assert re.fullmatch(r"Said:\nuh so spoke to siti at acme, they want ⟨[a-z]\d+⟩ CVs by friday", user)
    assert "Sections" not in user
