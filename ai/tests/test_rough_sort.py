"""The rough sort (meaning/rough_sort.py, 1.195.0): with the AI off, its limit
used or failing, a call's sentences, as said, each in the section nearest in
meaning, by the meaning model on this server; free, and nothing reworded."""

from __future__ import annotations

import os
import threading
import time
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pytest

from hiringplug_ai.contracts import DictationSection, DictationSortedJob, DictationSortJob, JobKind
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, dictation_sort
from hiringplug_ai.meaning import model as meaning_model
from hiringplug_ai.meaning.model import DIMENSIONS
from hiringplug_ai.meaning.rough_sort import (
    AT_ONCE,
    CUE,
    LONGEST,
    NEAR_ENOUGH,
    anchors,
    assign,
    cues,
    nearest,
    readable,
    rough_sort,
    sentences,
)
from hiringplug_ai.paid_switch import PAID_PAUSED, PaidAIPausedError
from hiringplug_ai.providers import Completion, ProviderError

SORT = "dso_01jbz6w0m0k8q9x2r3s4t5v6w7"
SCREENING = [
    DictationSection(key="rfl", label="RFL"),
    DictationSection(key="lf", label="LF"),
    DictationSection(key="current_salary", label="Current salary"),
    DictationSection(key="expected_salary", label="Expected salary"),
    DictationSection(key="notice_period", label="Notice period"),
]
CALL = (
    "Hi Mei, thanks for taking my call. Is now a good time? Yes, sure. "
    "So why are you thinking of leaving? Honestly there has been no promotion for three years "
    "and my manager left after the restructuring. What kind of role are you looking for next? "
    "I want a regional finance role with more exposure, ideally hybrid. "
    "And what are you drawing now? About RM ⟨1⟩ basic plus ⟨2⟩ months bonus. "
    "What would you expect? I am hoping for around ⟨3⟩. How long is your notice? One month. "
    "Okay, thank you, bye."
)


def test_sentences_are_split_as_written_on_stops_and_lines() -> None:
    assert sentences("No growth.  Wants regional!\nNotice one month? Yes") == [
        "No growth.",
        "Wants regional!",
        "Notice one month?",
        "Yes",
    ]
    # Chinese full stops, exclamation and question marks end a sentence without a space after them.
    assert sentences("想换工作。没有晋升\uff01真的吗\uff1f是的") == [
        "想换工作。",
        "没有晋升\uff01",
        "真的吗\uff1f",
        "是的",
    ]
    assert sentences("Salary RM ⟨1⟩k. Expects ⟨2⟩.") == ["Salary RM ⟨1⟩k.", "Expects ⟨2⟩."]
    assert sentences("  \n\n ") == []


def test_a_long_stretch_without_stops_is_read_in_pieces_cut_between_words() -> None:
    words = "and then we talked about the role and the team, " * 20
    pieces = sentences(words)
    assert len(pieces) > 1
    assert all(len(p) <= LONGEST for p in pieces)
    assert " ".join(pieces).split() == words.split(), "every word kept, in order"


def test_a_long_stretch_without_spaces_is_never_cut_inside_a_numbers_placeholder() -> None:
    # Chinese, no stop for a while: cut at the limit, but a placeholder there stays whole for Go to find.
    text = "他说" * 149 + "⟨12⟩" + "个月通知期" * 4
    pieces = sentences(text)
    assert len(pieces) > 1
    assert "".join(pieces) == text, "every character kept, in order"
    assert any("⟨12⟩" in p for p in pieces)


def test_a_section_is_read_by_its_name_its_description_and_what_people_say() -> None:
    own = anchors(DictationSection(key="rfl", label="RFL"))
    assert own[0] == "RFL"
    assert any("leave" in a for a in own[1:]), "the app's own sections come with things people say"
    custom = anchors(DictationSection(key="car", label="Car", description="Do they have their own car?"))
    assert custom == ["Car. Do they have their own car?"]
    assert readable("Earns ⟨12⟩ a month") == "Earns a number a month"


def test_each_sentence_goes_to_the_nearest_section_or_other() -> None:
    sentence_vectors = np.array([[1, 0, 0], [0, 1, 0], [0.1, 0.1, 0.99]], dtype=np.float32)
    anchor_vectors = np.array([[1, 0, 0], [0.9, 0.1, 0], [0, 1, 0]], dtype=np.float32)
    near = nearest(sentence_vectors, anchor_vectors, owners=[0, 0, 1])
    assert [k for k, _ in near] == [0, 1, 0]
    assert near[2][1] < 0.25
    assert assign(["a.", "b.", "c."], near) == [0, 1, -1], "near none: other"


def test_a_sentence_naming_a_salary_or_the_notice_is_nudged_towards_that_field() -> None:
    said = [
        "Expects around ⟨1⟩ a month.",
        "Drawing ⟨1⟩ basic now.",
        "Her notice period is one month.",
        "Expects to be promoted soon.",  # a salary's words without a number: not nudged
        "Has a cat.",
    ]
    nudge = cues(said, SCREENING)
    keys = [k.key for k in SCREENING]
    assert nudge[0].tolist() == pytest.approx([CUE if k == "expected_salary" else 0 for k in keys])
    assert nudge[1, keys.index("current_salary")] == pytest.approx(CUE)
    assert nudge[2, keys.index("notice_period")] == pytest.approx(CUE)
    assert not nudge[3].any()
    assert not nudge[4].any()
    # Malay said in an English call, its amounts hidden as any other.
    malay = cues(["Gaji now ⟨1⟩, lah.", "I minta ⟨2⟩.", "Notis dua bulan."], SCREENING)
    for k, key in enumerate(("current_salary", "expected_salary", "notice_period")):
        assert malay[k].tolist() == pytest.approx([CUE if x == key else 0 for x in keys])
    # Near a month's notice by meaning, a little nearer the expected salary: the nudge settles it.
    sentence = np.array([[1, 0]], dtype=np.float32)
    anchor = np.array([[0.46, 0.89], [0.43, 0.9]], dtype=np.float32)
    assert nearest(sentence, anchor, owners=[0, 1])[0][0] == 0
    assert nearest(sentence, anchor, owners=[0, 1], nudge=np.array([[0, CUE]], dtype=np.float32))[0][0] == 1


def test_a_fields_word_alone_never_puts_a_sentence_in_it() -> None:
    """Small talk that names a field's word ("notice") but means nothing of
    it stays in other: the nudge alone never reaches NEAR_ENOUGH."""
    assert CUE < NEAR_ENOUGH
    said = ["Did you notice the weather today?", "Yes."]
    anchor_vectors = np.eye(len(SCREENING), dtype=np.float32)
    near = nearest(
        np.zeros((2, len(SCREENING)), dtype=np.float32),
        anchor_vectors,
        owners=list(range(len(SCREENING))),
        nudge=cues(said, SCREENING),
    )
    assert assign(said, near) == [-1, -1]


def test_a_short_answer_follows_its_question() -> None:
    said = ["How long is your notice?", "One month.", "Has a cat."]
    near = [(2, 0.6), (0, 0.4), (1, 0.1)]
    assert assign(said, near) == [2, 2, -1]
    # An answer near nothing after a question near a section goes with it too.
    assert assign(["Why leave?", "The boss shouts at everyone daily."], [(0, 0.5), (3, 0.05)]) == [0, 0]
    # A question in other leaves its answer to itself.
    assert assign(["Good time?", "Yes."], [(0, 0.1), (1, 0.5)]) == [-1, 1]


class Stand:
    """A stand-in meaning model: each text is near the keys of the words it holds."""

    WORDS = ("leav", "looking", "drawing", "expect", "notice")

    def __init__(self) -> None:
        self.read: list[str] = []
        self.asked: list[str] = []

    def embed(self, texts: Sequence[str], *, query: bool = False) -> np.ndarray:
        self.read.extend(texts)
        if query:
            self.asked.extend(texts)
        out = np.zeros((len(texts), DIMENSIONS), dtype=np.float32)
        for i, text in enumerate(texts):
            hits = [k for k, w in enumerate(self.WORDS) if w in text.lower()]
            if hits:  # else near nothing
                out[i, hits[0]] = 1
        return out


def job(**extra: object) -> DictationSortJob:
    return DictationSortJob.model_validate(
        {
            "sortId": SORT,
            "text": CALL,
            "kind": "call",
            "sections": [s.model_dump() for s in SCREENING],
            **extra,
        }
    )


def deps(ai: object = None, meaning: object = None) -> Deps:
    return Deps(
        download=lambda u, n: b"",
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=1,
        ai=ai,  # type: ignore[arg-type]
        meaning=lambda: meaning,  # type: ignore[arg-type,return-value]
    )


def answer(follow: list) -> DictationSortedJob:  # type: ignore[type-arg]
    (f,) = follow
    assert f.queue == "core"
    assert f.kind == JobKind.dictation_sorted
    assert isinstance(f.payload, DictationSortedJob)
    return f.payload


class Refuses:
    """A provider that must not be asked."""

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        raise AssertionError("a rough sort never asks the AI")


def test_a_rough_sort_asks_no_ai_and_keeps_every_word_and_placeholder() -> None:
    stand = Stand()
    got = answer(dictation_sort.run(job(rough=True), deps(ai=Refuses(), meaning=stand)))
    assert got.rough is True
    assert got.error is None
    assert (got.model, got.inputTokens, got.outputTokens) == (None, 0, 0), "nothing charged"
    boxes = {s.key: s.text for s in got.sections}
    assert boxes["rfl"].startswith("So why are you thinking of leaving?")
    assert "One month." in boxes["notice_period"], "the answer follows its question"
    every = " ".join([*boxes.values(), got.other or ""])
    assert sorted(every.split()) == sorted(CALL.split()), "words as said, none added or left out"
    assert "⟨3⟩" in boxes["expected_salary"], "placeholders stay for Go to put the numbers back"
    assert not any("⟨" in t for t in stand.read), "the model reads a placeholder as a number"


def test_the_ai_off_its_limit_or_failing_falls_back_to_a_rough_sort() -> None:
    stand = Stand()
    off = answer(dictation_sort.run(job(), deps(ai=None, meaning=stand)))
    assert off.rough is True
    assert off.error is None

    class Paused:
        def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
            raise PaidAIPausedError(PAID_PAUSED)

    paused = answer(dictation_sort.run(job(), deps(ai=Paused(), meaning=stand)))
    assert paused.rough is True

    class Down:
        def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
            raise ProviderError("the AI provider is down")

    assert answer(dictation_sort.run(job(), deps(ai=Down(), meaning=stand))).rough is True

    class Garbled:
        def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
            return Completion(text="Sure! Here you go.", model="m", input_tokens=40, output_tokens=5)

    garbled = answer(dictation_sort.run(job(), deps(ai=Garbled(), meaning=stand)))
    assert garbled.rough is True
    assert (garbled.inputTokens, garbled.outputTokens) == (40, 5), "the failed answer was paid for"


def test_a_persons_own_notes_come_back_when_the_ai_brings_nothing_back_of_them() -> None:
    """They leave their box on the page once sorted: with nothing back, and no
    figure missing to tell by, they were gone without a word. 1.308.1"""

    class Nothing:
        def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
            text = '{"sections": {"rfl": "", "lf": " "}, "other": ""}'
            return Completion(text=text, model="m", input_tokens=40, output_tokens=5)

    notes = "Honestly there has been no promotion for three years. Has a cat."

    def sent(kind: str, meaning: Stand | None) -> DictationSortedJob:
        asked = DictationSortJob(sortId=SORT, text=notes, sections=SCREENING, kind=kind)
        return answer(dictation_sort.run(asked, deps(ai=Nothing(), meaning=meaning)))

    roughly = sent("notes", Stand())
    assert roughly.rough is True
    assert roughly.error is None
    back = " ".join([*(s.text for s in roughly.sections), roughly.other or ""])
    assert sorted(back.split()) == sorted(notes.split()), "every word"
    assert (roughly.inputTokens, roughly.outputTokens) == (40, 5), "the empty answer was paid for"

    left = sent("notes", None)
    assert left.error == dictation_sort.NOTHING, "why they stay as spoken"
    assert left.sections == []

    # A recorded call, or a part of it, may be small talk only; what a note said is kept by its page.
    for kind in ("call", "note"):
        got = sent(kind, Stand())
        assert (got.error, got.rough, got.sections, got.other) == (None, None, [], None), kind


def test_without_the_meaning_model_the_notes_stay_as_spoken_with_why() -> None:
    got = answer(dictation_sort.run(job(rough=True), deps(meaning=None)))
    assert got.rough is None
    assert got.sections == []
    assert got.error == dictation_sort.AI_OFF


def test_a_section_is_read_as_what_is_looked_for_and_what_was_said_as_it_is() -> None:
    """The meaning model reads a search with an instruction in front: a
    section looks for what was said about it, so it is the search."""
    stand = Stand()
    rough_sort("So why are you thinking of leaving?", SCREENING, stand.embed)
    assert stand.asked == [a for s in SCREENING for a in anchors(s)]
    assert "So why are you thinking of leaving?" in stand.read
    assert "So why are you thinking of leaving?" not in stand.asked


def test_two_calls_are_read_at_once_and_no_more() -> None:
    """A provider that fails leaves every call that ended together to a rough
    sort: they must not take the processors from the words being written down."""
    lock, reading, most = threading.Lock(), set[int](), list[int]()

    class Slow(Stand):
        def embed(self, texts: Sequence[str], *, query: bool = False) -> np.ndarray:
            with lock:
                reading.add(threading.get_ident())
                most.append(len(reading))
            time.sleep(0.02)
            vectors = super().embed(texts, query=query)
            with lock:
                reading.remove(threading.get_ident())
            return vectors

    def fails(texts: Sequence[str], *, query: bool = False) -> np.ndarray:
        raise RuntimeError("the model could not be read")

    for _ in range(AT_ONCE + 1):  # a call that fails leaves its turn to the next
        with pytest.raises(RuntimeError):
            rough_sort(CALL, SCREENING, fails)
    with ThreadPoolExecutor(8) as calls:
        got = list(calls.map(lambda _: rough_sort(CALL, SCREENING, Slow().embed), range(8)))
    assert max(most) == AT_ONCE == 2
    assert all(sorted_ == got[0] for sorted_ in got)


def test_a_note_said_aloud_is_never_sorted_roughly() -> None:
    note = DictationSortJob.model_validate(
        {"sortId": SORT, "text": "Spoke to Siti.", "kind": "note", "sections": []}
    )
    got = answer(dictation_sort.run(note, deps(ai=None, meaning=Stand())))
    assert got.rough is None
    assert got.error is not None


@pytest.fixture(scope="module")
def model() -> meaning_model.MeaningModel:
    if os.environ.get("HP_SKIP_MEANING_TESTS") == "1":
        pytest.skip("HP_SKIP_MEANING_TESTS=1")
    loaded = meaning_model.load()
    if loaded is None:
        pytest.fail("the meaning model is not installed: run `task setup` (or set HP_SKIP_MEANING_TESTS=1)")
    return loaded


def test_the_meaning_model_sorts_a_screening_call_roughly(model: meaning_model.MeaningModel) -> None:
    got = rough_sort(CALL, SCREENING, model.embed)
    assert "no promotion" in got.sections["rfl"]
    assert "regional finance role" in got.sections["lf"]
    assert "basic plus ⟨2⟩ months bonus" in got.sections["current_salary"]
    assert "hoping for around ⟨3⟩" in got.sections["expected_salary"]
    assert "One month." in got.sections["notice_period"]
    assert "thank you, bye" in got.other, "small talk answers no section"
    # Said without a question before it: a salary per month is no notice period.
    told = rough_sort(
        "She is leaving because the company is restructuring. Her notice period is one month. "
        "Expects around ⟨1⟩ a month. Currently drawing ⟨2⟩ basic.",
        SCREENING,
        model.embed,
    )
    assert told.sections["expected_salary"] == "Expects around ⟨1⟩ a month."
    assert told.sections["current_salary"] == "Currently drawing ⟨2⟩ basic."
    assert told.sections["notice_period"] == "Her notice period is one month."
    # Small talk with a field's word in it is no answer to that field.
    chat = rough_sort("Did you notice the weather today? Yes.", SCREENING, model.embed)
    assert (chat.sections, chat.other) == ({}, "Did you notice the weather today?\nYes.")


def test_the_meaning_model_sorts_a_business_development_call_roughly(
    model: meaning_model.MeaningModel,
) -> None:
    sections = [
        DictationSection(key="needs", label="Hiring needs (roles, headcount, seniority)"),
        DictationSection(key="how_they_hire", label="How they hire now (in-house, agencies)"),
        DictationSection(key="terms", label="Fees and terms"),
        DictationSection(key="timing", label="Timing"),
    ]
    call = (
        "Thanks for your time Farid. We are looking for two finance managers and an accounts executive. "
        "Right now HR posts ads on JobStreet and we use one other agency. "
        "Your fee would be ⟨1⟩ percent with a ⟨2⟩ month guarantee? We want them on board before March."
    )
    got = rough_sort(call, sections, model.embed)
    assert "two finance managers" in got.sections["needs"]
    assert "one other agency" in got.sections["how_they_hire"]
    assert "guarantee" in got.sections["terms"]
    assert "before March" in got.sections["timing"]
