"""A call's notes go to Go line by line while the AI still writes them
(1.291.0), read as the whole answer is, its figures checked."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field

import pytest

from hiringplug_ai.contracts import (
    DictationNotesKind,
    DictationSection,
    DictationSortedJob,
    DictationSortedText,
    DictationSortPartJob,
    JobKind,
)
from hiringplug_ai.jobs import dictation_sort
from hiringplug_ai.jobs.dictation_sort_answer import placed, read
from hiringplug_ai.jobs.dictation_sort_figures import Hidden
from hiringplug_ai.jobs.dictation_sort_parts import PART_EVERY_SECONDS, Parts, whole_lines
from hiringplug_ai.providers import Completion
from hiringplug_ai.queue import FollowUp

from .test_dictation_sort import copied, deps, job

SECTIONS = [DictationSection(key="rfl", label="RFL"), DictationSection(key="lf", label="LF")]


def boxes(answer: str) -> dict[str, list[str]]:
    """The lines of each box of an answer (or of the part of it that is whole)."""
    sections, other = placed(read(answer), SECTIONS)
    return {**{s.key: s.text.splitlines() for s in sections}, "": (other or "").splitlines()}


QUOTED = (
    r'{"sections": {"rfl": "- No growth\n- The \"politics\", said twice\n", '
    r'"lf": "- C:\\new \u4e2d\n- Regional"}, "other": "- Has a {cat}"}'
)
# As an AI writes it now and then: a fence round it, a section as a list, a line broken as it is.
FENCED = (
    '```json\n{"sections": {"rfl": ["- No growth", "- Politics"],\n'
    ' "lf": "- Regional\n- Remote"}, "other": ""}\n```'
)
OTHER_FIRST = '{"other": "- Has a cat, [two] dogs", "sections": {"LF": "- Regional", "rfl": "- No growth"}}'


@pytest.mark.parametrize("answer", [QUOTED, FENCED, OTHER_FIRST])
def test_wherever_an_answer_stops_its_whole_lines_are_read(answer: str) -> None:
    whole = boxes(answer)
    seen: dict[str, list[str]] = {}
    for end in range(len(answer) + 1):
        so_far = whole_lines(answer[:end])
        if not so_far:
            continue
        json.loads(so_far, strict=False)
        now = {box: lines for box, lines in boxes(so_far).items() if lines}
        for box, lines in now.items():
            assert lines == whole[box][: len(lines)], f"half a line after {answer[:end]!r}"
            assert len(lines) >= len(seen.get(box, [])), "never fewer than before"
        seen = now
    assert seen == {box: lines for box, lines in whole.items() if lines}


def test_no_answer_yet_or_words_alone_have_no_whole_line() -> None:
    for text in ("", "Sure! Here are the notes }", '{"sections": {"rfl', '{"sections": {"rfl": "- No gro'):
        assert whole_lines(text) == ""


class Clock:
    now = 100.0

    def __call__(self) -> float:
        return self.now


def test_parts_go_about_once_a_second_and_only_when_there_is_more() -> None:
    clock, sent = Clock(), list[tuple[list[DictationSortedText], str | None]]()
    parts = Parts(lambda s, o: sent.append((s, o)), SECTIONS, Hidden("no figures"), clock)
    parts.add('{"sections": {"rfl": "- No gro')
    assert sent == [], "half a line is not shown"
    clock.now += 0.25
    parts.add(r"wth\n- Pol")
    assert sent == [([DictationSortedText(key="rfl", text="- No growth")], None)], "the first line at once"
    clock.now += 0.25
    parts.add(r'itics\n- Boss left", "lf": "- Regional\n')
    assert len(sent) == 1, "each part is a job and a write"
    clock.now += PART_EVERY_SECONDS
    parts.add("- ")
    assert sent[1][0] == [
        DictationSortedText(key="rfl", text="- No growth\n- Politics\n- Boss left"),
        DictationSortedText(key="lf", text="- Regional"),
    ]
    clock.now += PART_EVERY_SECONDS
    parts.add("Rem")
    assert len(sent) == 2, "nothing more is whole"


@dataclass
class Writing:
    """A provider that writes its answer a few characters at a time, the figures copied (copied)."""

    reply: str
    spoil: Callable[[str], str] = lambda text: text
    streamed: list[int] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        return Completion(
            text=self.spoil(copied(self.reply, user)), model="m", input_tokens=30, output_tokens=9
        )

    def stream(
        self, system: str, user: str, *, max_tokens: int, on_text: Callable[[str], None]
    ) -> Completion:
        done = self.complete(system, user, max_tokens=max_tokens)
        self.streamed.append(max_tokens)
        for at in range(0, len(done.text), 7):
            on_text(done.text[at : at + 7])
        return done


REPLY = (
    r'{"sections": {"rfl": "- No growth\n- Boss left", "current_salary": "- Basic: RM ⟨1⟩\n- No bonus", '
    r'"expected_salary": "- Asks ⟨2⟩k"}, "other": "- Has a cat\n- Notice: ⟨3⟩ month"}'
)


def told(
    ai: Writing, monkeypatch: pytest.MonkeyPatch, kind: str = "call", every: float = 0.0
) -> tuple[list[DictationSortPartJob], DictationSortedJob]:
    """Every part a sort told Go of (`every` so many seconds), and its whole answer."""
    monkeypatch.setattr("hiringplug_ai.jobs.dictation_sort_parts.PART_EVERY_SECONDS", every)
    monkeypatch.setattr("hiringplug_ai.jobs.dictation_sort_parts.FIRST_EVERY_SECONDS", 0.0)
    follow_ups: list[FollowUp] = []
    with_tell = deps(None)
    payload = job().model_copy(update={"kind": DictationNotesKind(kind)})
    if kind == "note":
        payload = payload.model_copy(update={"sections": []})
    [done] = dictation_sort.run(
        payload, type(with_tell)(**{**vars(with_tell), "ai": ai, "tell": follow_ups.append})
    )
    parts = []
    for part in follow_ups:
        assert (part.queue, part.kind) == ("core", JobKind.dictation_sort_part)
        assert isinstance(part.payload, DictationSortPartJob)
        parts.append(part.payload)
    assert isinstance(done.payload, DictationSortedJob)
    return parts, done.payload


def test_a_calls_notes_are_told_as_they_are_written(monkeypatch: pytest.MonkeyPatch) -> None:
    parts, whole = told(Writing(REPLY), monkeypatch)
    assert [{s.key: s.text for s in p.sections} | ({"": p.other} if p.other else {}) for p in parts] == [
        {"rfl": "- No growth"},
        {"rfl": "- No growth\n- Boss left"},
        {"rfl": "- No growth\n- Boss left", "current_salary": "- Basic: RM ⟨1⟩"},
        {"rfl": "- No growth\n- Boss left", "current_salary": "- Basic: RM ⟨1⟩\n- No bonus"},
        {
            "rfl": "- No growth\n- Boss left",
            "current_salary": "- Basic: RM ⟨1⟩\n- No bonus",
            "expected_salary": "- Asks ⟨2⟩k",
        },
        {
            "rfl": "- No growth\n- Boss left",
            "current_salary": "- Basic: RM ⟨1⟩\n- No bonus",
            "expected_salary": "- Asks ⟨2⟩k",
            "": "- Has a cat",
        },
        {
            "rfl": "- No growth\n- Boss left",
            "current_salary": "- Basic: RM ⟨1⟩\n- No bonus",
            "expected_salary": "- Asks ⟨2⟩k",
            "": "- Has a cat\n- Notice: ⟨3⟩ month",
        },
    ], "whole lines, with Go's placeholders"
    assert [s.text for s in whole.sections] == [s.text for s in parts[-1].sections], (
        "the whole answer follows as before"
    )
    assert (whole.other, whole.inputTokens, whole.outputTokens) == (parts[-1].other, 30, 9)


def test_a_line_whose_figure_the_ai_made_up_waits_for_the_whole_answer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Its second figure is a code nobody gave, and again when asked once more: marked, in the notes to keep.
    ai = Writing(REPLY, spoil=lambda text: text.replace("Asks ⟨", "Asks ⟨9"))
    parts, whole = told(ai, monkeypatch)
    shown = "\n".join(s.text for p in parts for s in p.sections)
    assert "Basic: RM ⟨1⟩" in shown
    assert "Asks" not in shown
    assert len(ai.streamed) == 2, "asked once more"
    assert "- Asks (?)k" in [s.text for s in whole.sections]


def test_an_answer_asked_for_again_shows_all_its_lines_meanwhile(monkeypatch: pytest.MonkeyPatch) -> None:
    # The second answer takes as long as the first: what the first one wrote last is not held back till then.
    ai = Writing(REPLY, spoil=lambda text: text.replace("Asks ⟨", "Asks ⟨9"))
    parts, _ = told(ai, monkeypatch, every=3600.0)
    assert [({s.key: s.text for s in p.sections}, p.other) for p in parts] == [
        ({"rfl": "- No growth"}, None),
        (
            {"rfl": "- No growth\n- Boss left", "current_salary": "- Basic: RM ⟨1⟩\n- No bonus"},
            "- Has a cat\n- Notice: ⟨3⟩ month",
        ),
        ({"rfl": "- No growth"}, None),
    ], "the first answer's first line, all of it, then the second answer from its start"


def test_a_note_and_a_provider_that_cannot_stream_come_back_whole(monkeypatch: pytest.MonkeyPatch) -> None:
    ai = Writing(r'{"sections": {}, "other": "- Basic: RM ⟨1⟩\n- Asks ⟨2⟩k, notice ⟨3⟩ month"}')
    parts, whole = told(ai, monkeypatch, kind="note")
    assert parts == [], "a note has no boxes to show it in"
    assert whole.other == "- Basic: RM ⟨1⟩\n- Asks ⟨2⟩k, notice ⟨3⟩ month"
    assert ai.streamed == []
