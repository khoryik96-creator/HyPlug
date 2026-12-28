"""dictation.sort's hidden figures (jobs/dictation_sort_figures.py, 1.261.11): an AI that
counts them itself instead of copying them never puts a wrong amount in the notes.
Stand-ins for the AI; made-up calls and people."""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from itertools import combinations, count, pairwise, product
from types import SimpleNamespace

import pytest

from hiringplug_ai.contracts import DictationSortedJob, DictationSortJob
from hiringplug_ai.jobs import dictation_sort
from hiringplug_ai.jobs.dictation_sort_figures import DIGITS, LETTERS, Fit, Hidden, codes
from hiringplug_ai.providers import Completion, CutOffError, ProviderError
from hiringplug_ai.queue import LeaseLostError

from .test_dictation_sort import SORT, copied, figures
from .test_rough_sort import SCREENING, Stand, answer, deps

NUMBER = re.compile(r"\d[\d,.]*\d|\d")


def hidden(said: str) -> tuple[str, list[str]]:
    """A text as Go sends it (Mask, sort_domain.go), and its numbers."""
    n = count(1)
    return NUMBER.sub(lambda m: f"⟨{next(n)}⟩", said), NUMBER.findall(said)


def put_back(notes: str, amounts: list[str]) -> str:
    """The notes as the recruiter reads them (Go's Unmask, which refuses a number the text has not)."""
    numbers = {f"⟨{n}⟩": amount for n, amount in enumerate(amounts, 1)}
    return re.sub(r"⟨\d+⟩", lambda m: numbers[m[0]], notes)


# A call, noted: what is asked for is not in the order it was said.
CALL, CALLS = hidden(
    "Hi Arif, is 10:30 still a good time? Yes. How long have you been with Northwind Trading? I joined in "
    "2019 as a finance manager, and I lead a team of 7. Why leave? We were bought last year and the office "
    "moves to Klang, so I drive 45 km each way. What are you on now? My basic salary is 8,500, with a car "
    "allowance of 650 and 120 for the phone. Any bonus? It was 3 months last year. What do you hope for? I "
    "expect 10,200, or 9,800 when there are shares. How long is your notice? It is 60 days, and 14 days of "
    "leave can go against it. Any other interviews? A factory in Ipoh offered 9,900 by mouth, and I must "
    "answer them by the 28th."
)
NOTED = {
    "rfl": "- Company bought last year; the office moves to Klang\n- Drives ⟨5⟩ km each way",
    "current_salary": "- Basic salary ⟨6⟩\n- Car allowance ⟨7⟩, phone ⟨8⟩\n- Bonus last year: ⟨9⟩ months",
    "expected_salary": "- Expects ⟨10⟩, or ⟨11⟩ with shares",
    "notice_period": "- Notice ⟨12⟩ days; ⟨13⟩ days of leave can go against it",
    "other": "- Finance manager since ⟨3⟩, leads a team of ⟨4⟩\n- A factory in Ipoh offered ⟨14⟩ by mouth; "
    "answer by the ⟨15⟩th",
}
# A person's own notes, moved word for word: every number is in the answer.
OWN, OWNS = hidden(
    "Dana Lim, basic 6,200 and transport 300. Notice 2 months, 9 days leave left. With Northwind since 2017, "
    "leads 4 people. Hopes for 7,500 with a regional role. Left out of the 2025 promotion."
)
MOVED = {
    "rfl": "Left out of the ⟨8⟩ promotion.",
    "lf": "Hopes for ⟨7⟩ with a regional role.",
    "current_salary": "basic ⟨1⟩ and transport ⟨2⟩.",
    "notice_period": "Notice ⟨3⟩ months, ⟨4⟩ days leave left.",
    "other": "Dana Lim, With Northwind since ⟨5⟩, leads ⟨6⟩ people.",
}
CASES = {"call": (CALL, NOTED), "note": (CALL, {"other": "\n".join(NOTED.values())}), "notes": (OWN, MOVED)}

Way = Callable[[str, str], str]


def counted(notes: str, asked: str) -> str:
    """As the real AI did it in 2 of 24 whole calls: its figures 1, 2, 3 as it wrote them."""
    n = count(1)
    return re.sub(r"⟨\d+⟩", lambda m: f"⟨{next(n)}⟩", notes)


def in_order(notes: str, asked: str) -> str:
    """Counted in what it was given: the call's figures one after the other as it writes."""
    sent = iter(figures(asked))
    return re.sub(r"⟨\d+⟩", lambda m: next(sent), notes)


def partly(notes: str, asked: str) -> str:
    """Four of the call's 13 figures in the wrong place."""
    wrong = {"3": "10", "4": "11", "14": "6", "15": "7"}
    return copied(re.sub(r"⟨(\d+)⟩", lambda m: f"⟨{wrong.get(m[1], m[1])}⟩", notes), asked)


def bare(notes: str, asked: str) -> str:
    return re.sub("[⟨⟩]", "", copied(notes, asked))


def digits_alone(notes: str, asked: str) -> str:
    """The digits of the codes taken for the numbers, as the real AI did it in 1 of 136 answers."""
    return re.sub(r"⟨[a-z](\d+)⟩", r"\1", copied(notes, asked))


def one_left_out(notes: str, asked: str) -> str:
    return copied(notes.replace(", ⟨4⟩ days leave left", ""), asked)


def example(notes: str, asked: str) -> str:
    """One number made up: the prompt's own example (the code of the car allowance, in the call)."""
    return copied(notes, asked).replace(figures(asked)[6], "⟨q74⟩")


def three_made_up(notes: str, asked: str) -> str:
    """As the real AI counted on from the example the prompt had: ⟨a0⟩, then ⟨a1⟩, ⟨a2⟩, ⟨a3⟩."""
    n, made_up = count(1), set(figures(asked)[4:7])
    return re.sub(r"⟨\w+⟩", lambda m: f"⟨a{next(n)}⟩" if m[0] in made_up else m[0], copied(notes, asked))


def half(notes: str, asked: str) -> str:
    """Every figure right, and half of the notes gone."""
    boxes = json.loads(notes)
    return copied(json.dumps(boxes | {"other": ""}, ensure_ascii=False), asked)


def garbled(notes: str, asked: str) -> str:
    return "Sure! Here are the notes."


def down(notes: str, asked: str) -> str:
    raise ProviderError("the AI provider is down")


def cut_off(notes: str, asked: str) -> str:
    raise CutOffError(Completion(text='{"sections', model="m", input_tokens=1000, output_tokens=200))


@dataclass
class StandIn:
    """An AI that writes these notes, its figures as `ways` has it for its first answer, its second..."""

    notes: str
    ways: Sequence[Way]
    asked: list[str] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        way = self.ways[min(len(self.asked), len(self.ways) - 1)]
        self.asked.append(user)
        return Completion(text=way(self.notes, user), model="m", input_tokens=1000, output_tokens=200)


def reply(boxes: dict[str, str]) -> str:
    sections = {key: text for key, text in boxes.items() if key != "other"}
    return json.dumps({"sections": sections, "other": boxes.get("other", "")}, ensure_ascii=False)


def asked_with(kind: str, said: str) -> DictationSortJob:
    sections = [] if kind == "note" else [s.model_dump() for s in SCREENING]
    return DictationSortJob.model_validate({"sortId": SORT, "text": said, "kind": kind, "sections": sections})


def sort(
    kind: str, *ways: Way, meaning: object = None, within: float | None = None
) -> tuple[DictationSortedJob, StandIn]:
    said, boxes = CASES[kind]
    ai = StandIn(reply(boxes), ways)
    its = replace(deps(ai, meaning), within=within)
    return answer(dictation_sort.run(asked_with(kind, said), its)), ai


def boxes_of(got: DictationSortedJob) -> dict[str, str]:
    return {**{s.key: s.text for s in got.sections}, "other": got.other or ""}


@pytest.mark.parametrize("way", [counted, in_order, digits_alone])
@pytest.mark.parametrize("kind", ["call", "note", "notes"])
def test_an_ai_that_does_not_copy_the_figures_is_asked_again(kind: str, way: Way) -> None:
    """Before 1.261.11 the notes of this call read "Basic salary 30, car allowance 2019"."""
    got, ai = sort(kind, way, copied)
    assert (got.error, got.rough) == (None, None)
    assert boxes_of(got) == CASES[kind][1], "each figure with its own words"
    assert len(ai.asked) == 2
    assert ai.asked[0] == ai.asked[1]
    assert (got.inputTokens, got.outputTokens) == (2000, 400), "both answers were paid for"


def test_the_notes_read_as_the_call_was_said() -> None:
    got, _ = sort("call", counted, copied)
    read = put_back("\n".join(boxes_of(got).values()), CALLS)
    assert "Drives 45 km" in read
    assert "Basic salary 8,500\n- Car allowance 650, phone 120\n- Bonus last year: 3 months" in read
    assert "Expects 10,200, or 9,800 with shares" in read
    assert "A factory in Ipoh offered 9,900 by mouth; answer by the 28th" in read


WRONG = [counted, in_order, partly, digits_alone, bare, three_made_up]


@pytest.mark.parametrize(
    ("kind", "way"), [*product(["call", "note"], WRONG), ("note", example), ("notes", example)]
)
def test_wrong_twice_no_notes_of_the_ais_are_used(kind: str, way: Way) -> None:
    got, ai = sort(kind, way)
    assert len(ai.asked) == 2, "asked once more, never on and on"
    assert (got.sections, got.other, got.rough) == ([], None, None)
    assert got.error == dictation_sort.LOST
    assert (got.inputTokens, got.outputTokens) == (2000, 400)


@pytest.mark.parametrize("kind", ["call", "notes"])
def test_wrong_twice_a_call_is_sorted_roughly_with_all_that_was_said(kind: str) -> None:
    meaning = Stand()
    got, _ = sort(kind, counted, meaning=meaning)
    said = CASES[kind][0]
    assert (got.error, got.rough, got.inputTokens) == (None, True, 2000)
    assert sorted(" ".join(boxes_of(got).values()).split()) == sorted(said.split()), "Go's placeholders too"
    assert not any(re.search(r"⟨|\b[a-z]\d", read) for read in meaning.read), "never sees a code"


def test_one_number_made_up_twice_is_marked_in_a_calls_notes() -> None:
    """1.291.1: one of a hundred cost all of them, and the call came back as a rough sort."""
    got, ai = sort("call", example)
    assert (len(ai.asked), got.error, got.rough) == (2, None, None), "asked once more first"
    marked = NOTED | {"current_salary": NOTED["current_salary"].replace("⟨7⟩", "(?)")}
    assert boxes_of(got) == marked
    read = put_back("\n".join(boxes_of(got).values()), CALLS)
    assert "- Basic salary 8,500\n- Car allowance (?), phone 120" in read, "the others are as they were said"


@pytest.mark.parametrize(("second", "kept"), [(copied, NOTED), (half, None), (counted, None), (down, None)])
def test_notes_with_one_number_made_up_stay_unless_the_next_are_as_full(
    second: Way, kept: dict[str, str] | None
) -> None:
    """The real AI, asked again for one number, wrote half as much with every number right: ten facts of
    the call were gone."""
    got, _ = sort("call", example, second)
    assert got.error is None
    assert boxes_of(got) == (kept or boxes_of(sort("call", example)[0]))


def test_an_answer_that_copies_is_asked_for_once() -> None:
    for kind, (_, boxes) in CASES.items():
        got, ai = sort(kind, copied)
        assert (len(ai.asked), boxes_of(got), got.inputTokens) == (1, boxes, 1000)


def test_every_number_of_a_persons_own_notes_comes_back() -> None:
    """Go refuses them otherwise: an answer that left one out is asked for again, and never used."""
    for ways in ([copied], [one_left_out, copied]):
        got, ai = sort("notes", *ways)
        assert (len(ai.asked), boxes_of(got)) == (len(ways), MOVED)
        assert put_back(boxes_of(got)["lf"], OWNS) == "Hopes for 7,500 with a regional role."
    assert sort("notes", one_left_out)[0].error == dictation_sort.LOST
    assert sort("notes", one_left_out, meaning=Stand())[0].rough


@pytest.mark.parametrize("second", [down, garbled, cut_off, bare, partly])
@pytest.mark.parametrize("first", [in_order, partly])
def test_notes_in_doubt_are_never_used_for_want_of_better_ones(first: Way, second: Way) -> None:
    got, ai = sort("call", first, second)
    assert (len(ai.asked), got.error, got.sections) == (2, dictation_sort.LOST, [])
    assert got.inputTokens == (1000 if second is down else 2000), "an answer of no use is paid for as well"


@pytest.mark.parametrize(
    ("figures", "beside", "mixed_up"),
    [
        (6, 4, False),
        (6, 3, True),
        (10, 7, False),
        (10, 6, True),
        (60, 47, False),
        (60, 46, True),
        (5, 0, False),
    ],
)
def test_one_figure_in_five_and_one_may_stand_beside_other_words(
    figures: int, beside: int, mixed_up: bool
) -> None:
    fit = Fit(figures, 0, figures, beside)
    assert (fit.wrong, fit.refused) == (mixed_up, mixed_up)


@pytest.mark.parametrize(
    ("figures", "lost", "refused"),
    [
        (60, 0, False),
        (60, 1, False),
        (60, 12, False),
        (60, 13, True),
        (6, 1, False),
        (6, 2, True),
        (3, 1, False),
    ],
)
def test_one_figure_in_five_of_a_calls_notes_may_be_marked(figures: int, lost: int, refused: bool) -> None:
    fit = Fit(figures, lost, figures, figures - lost)
    assert (fit.wrong, fit.refused) == (lost > 0, refused)
    assert replace(fit, instead=True).refused is (lost > 0), "none in a note that takes the words' place"


@pytest.mark.parametrize(
    ("first", "second", "better"),
    [
        ((60, 0, 60, 21), (55, 0, 55, 54), True),
        ((60, 0, 60, 45), (55, 0, 55, 41), False),
        ((60, 1, 60, 58), (55, 0, 55, 50), True),
        ((60, 1, 60, 59), (47, 0, 47, 47), False),
        ((60, 1, 60, 59), (60, 2, 60, 60), False),
        ((60, 2, 60, 58), (60, 1, 60, 58), True),
        ((60, 1, 60, 59), (60, 0, 60, 30), False),
        ((60, 0, 60, 45), (55, 1, 55, 55), True),
        ((1, 1, 1, 0), (1, 0, 1, 1), True),
        ((60, 0, 60, 45), (20, 0, 20, 20), False),
        ((1, 1, 1, 0), (0, 0, 0, 0), False),
        ((9, 0, 9, 6), (8, 0, 0, 0), False),
    ],
)
def test_the_better_of_two_answers(
    first: tuple[int, int, int, int], second: tuple[int, int, int, int], better: bool
) -> None:
    """One that can be used, then the fewest figures lost, then the higher share; never one that left
    much of the notes out (most of them, or a fifth when the first can be used but for a number), or one
    whose figures cannot be compared at all (in another language)."""
    assert Fit(*second).better_than(Fit(*first)) is better


@pytest.mark.parametrize(
    ("kind", "within", "seconds", "asks"),
    [("call", 300, 145, 2), ("call", 300, 155, 1), ("note", 150, 70, 2), ("note", 150, 80, 1)],
)
def test_the_ai_is_asked_again_while_half_of_its_time_is_left(
    monkeypatch: pytest.MonkeyPatch, kind: str, within: float, seconds: float, asks: int
) -> None:
    """A minute of it may have gone by before a busy provider took the first question."""
    clock = iter([100.0, 100.0 + seconds])
    monkeypatch.setattr(dictation_sort, "time", SimpleNamespace(monotonic=lambda: next(clock)))
    got, ai = sort(kind, counted, copied, within=within)
    assert len(ai.asked) == asks
    assert got.error == (None if asks == 2 else dictation_sort.LOST), (
        "never the wrong figures for lack of time"
    )


def test_the_job_is_kept_before_it_asks_again() -> None:
    ai = StandIn(reply(NOTED), [counted, copied])
    asked_before: list[int] = []
    kept = replace(deps(ai), keep_alive=lambda: asked_before.append(len(ai.asked)))
    answer(dictation_sort.run(asked_with("call", CALL), kept))
    assert asked_before == [1]

    def lost() -> None:
        raise LeaseLostError("another worker has it")

    ai = StandIn(reply(NOTED), [counted, copied])
    with pytest.raises(LeaseLostError):
        dictation_sort.run(asked_with("call", CALL), replace(deps(ai), keep_alive=lost))
    assert len(ai.asked) == 1, "never paid for twice by two workers"


def test_the_log_has_how_many_figures_and_the_share_alone(caplog: pytest.LogCaptureFixture) -> None:
    plain = {*logging.makeLogRecord({}).__dict__, "message"}
    with caplog.at_level(logging.INFO, logger=dictation_sort.__name__):
        sort("call", partly, copied)
        sort("call", example)
        sort("call", partly)
        ai = StandIn(reply({"other": "- Grundgehalt ⟨1⟩"}), [copied])
        dictation_sort.run(asked_with("call", "Basic ⟨1⟩."), deps(ai))
    said = [{k: v for k, v in r.__dict__.items() if k not in plain} for r in caplog.records]
    known = {"sort_id": SORT, "sections": 4, "call": True, "rough": False, "ok": True}
    assert said == [
        {**known, "answers": 2, "figures": 13, "figures_lost": 0, "figures_fit": 1.0},
        {**known, "answers": 2, "figures": 13, "figures_lost": 1, "figures_fit": 0.92},
        {
            **known,
            "answers": 2,
            "figures": 13,
            "figures_lost": 0,
            "figures_fit": 0.69,
            "sections": 0,
            "ok": False,
        },
        {**known, "answers": 1, "figures": 1, "figures_lost": 0, "figures_fit": None, "sections": 0},
    ]


WORDS = ["".join(w) for w in product(("ba", "ce", "di", "fo", "gu", "ha", "ki", "lo", "mu", "ne"), repeat=3)]


@pytest.mark.parametrize("many", [1, 8, 9, 64, 65, 512, 513, 700, 999])
def test_a_call_of_many_figures_comes_back_as_it_was(many: int) -> None:
    lines = [f"- The {WORDS[n]} costs ⟨{n}⟩." for n in range(1, many + 1)]
    ai = StandIn(reply({"other": "\n".join(reversed(lines))}), [copied])
    got = answer(dictation_sort.run(asked_with("call", "\n".join(lines)), deps(ai)))
    assert got.other == "\n".join(reversed(lines))
    sent = figures(ai.asked[0])
    assert len(set(sent)) == len(sent) == many, "each number has a code of its own"
    assert len({len(code) for code in sent}) == 1, "none is the beginning of another"


def test_the_codes_have_no_order() -> None:
    for many in (8, 64, 512, 999):
        said = [int(code[1:]) for code in codes(many)]
        ups = [b > a for a, b in pairwise(said)]
        assert 0.4 < sum(ups) / len(ups) < 0.6, "up as often as down"
    few = [int(code[1:]) for code in codes(8)]
    assert all((a < b) != (b < c) for a, b, c in zip(few, few[1:], few[2:], strict=False)), "never two on end"


@pytest.mark.parametrize("many", [8, 64, 999])
def test_a_code_with_a_character_wrong_is_nobodys(many: int) -> None:
    given = set(codes(many))
    for code in given:
        wrong = {code[:i] + c + code[i + 1 :] for i in range(len(code)) for c in LETTERS + DIGITS + "a01lsx"}
        missing = {code[:i] + code[i + 1 :] for i in range(len(code))}
        twice = {code[:i] + code[i] + code[i:] for i in range(len(code))}
        over = {
            code[:i] + code[j] + code[i + 1 : j] + code[i] + code[j + 1 :]
            for i, j in combinations(range(1, len(code)), 2)
        }
        assert not (wrong | missing | twice | over) - {code} & given


def test_the_examples_in_the_prompts_are_never_a_figure() -> None:
    given = {code for many in (8, 64, 512, 999) for code in codes(many)}
    for system in (dictation_sort.SYSTEM, dictation_sort.SYSTEM_CALL, dictation_sort.SYSTEM_NOTE):
        examples = figures(system)
        assert examples
        assert not {e.strip("⟨⟩") for e in examples} & given
        assert {Hidden(CALL).back(e) for e in examples} == {"⟨0⟩"}, "a number no text has: Go refuses it"
        assert not re.search(r"⟨\d", system), "nothing to count on from"
        assert "have no order" in system
        assert "every letter and digit" in system
        assert "their digits say nothing about the numbers" in system
        assert "with the words it was said with" in system


def test_a_time_of_day_comes_back_as_it_was() -> None:
    said, amounts = hidden("Call Mei Tan back at 4:30 pm on 5/1, not 16.30.")
    ai = StandIn(reply({"other": "- Call Mei Tan back at ⟨1⟩:⟨2⟩ pm on ⟨3⟩/⟨4⟩, not ⟨5⟩"}), [copied])
    got = answer(dictation_sort.run(asked_with("note", said), deps(ai)))
    assert put_back(got.other or "", amounts) == "- Call Mei Tan back at 4:30 pm on 5/1, not 16.30"


@pytest.mark.parametrize(
    "written",
    ["<{}>", "< {}>", "⟨ {} ⟩", "⟩{}⟩", "\u3008{}\u3009", "\u300a{}\u300b", "\uff1c{}\uff1e", "\u2039{}>"],
)
def test_a_code_in_other_brackets_or_in_capitals_is_understood(written: str) -> None:
    text = Hidden("Basic ⟨1⟩, car ⟨2⟩.")
    code = figures(text.text)[1].strip("⟨⟩")
    for said in (code, code.upper(), f"{code[0]} {code[1:]}"):
        assert text.back(f"Car {written.format(said)}k") == "Car ⟨2⟩k"


@pytest.mark.parametrize(
    "written",
    ["{}", "RM {}k", "RM{}", "({})", "[{}]", "at {}pm", "{}km", "{}months", "\u85aa\u6c34{}\u5143", "⟨{}"],
)
def test_a_code_without_its_brackets_is_never_guessed(written: str) -> None:
    text = Hidden("Basic ⟨1⟩, car ⟨2⟩.")
    code = figures(text.text)[1].strip("⟨⟩")
    for line in (written.format(code), written.format(code.upper())):
        assert text.back(line) == line
        assert text.fit(line).lost == 1, "the AI is asked again"
        assert text.marked(line) == written.removeprefix("⟨").format("(?)")


def test_digits_are_a_codes_only_beside_the_words_of_its_number() -> None:
    text = Hidden(CALL)
    year = figures(text.text)[2].strip("⟨⟩")[1:]
    assert text.fit(f"- Finance manager since {year}").lost == 1
    assert text.fit(f"- Finance manager, {year}k").lost == 1
    assert text.marked(f"- Finance manager, {year}k, room b{year}") == "- Finance manager, (?)k, room b(?)"
    said_in_words = (
        f"- Swims {year} minutes\n- Finance manager for 3 years, 1,{year} people, {year}.5 or 2.{year}"
    )
    assert text.fit(said_in_words).lost == 0, "three years is no code: one has two digits or more"
    assert text.marked(said_in_words) == said_in_words


def test_a_note_of_one_figure_never_has_a_codes_digits_in_its_place() -> None:
    ai = StandIn(reply({"other": "- Basic ⟨1⟩k"}), [digits_alone, copied])
    got = answer(dictation_sort.run(asked_with("note", "Basic is ⟨1⟩k."), deps(ai)))
    assert (len(ai.asked), got.other) == (2, "- Basic ⟨1⟩k")


@pytest.mark.parametrize("written", ["⟨j?⟩", "⟨⟩", "⟨amount⟩", "⟨r93, z45⟩", "⟨r93 or z45⟩", "⟨6⟩", "<6>"])
def test_a_code_the_ai_was_not_sure_of_is_asked_for_again(written: str) -> None:
    """The real AI wrote "but has only ⟨j?⟩" once: until 1.261.11 the notes would have shown just that."""
    text = Hidden(CALL)
    back = text.back(f"Basic salary {written}")
    assert back == "Basic salary ⟨0⟩", "a number no text has: Go refuses it"
    assert text.fit(back).lost == 1


@pytest.mark.parametrize("own", ["<b>", "a < b > c", "BMW X5", "B2B", "b2b", "f2f", "N95", "Q3", "F16"])
def test_words_that_look_like_a_code_are_none(own: str) -> None:
    text = Hidden(" ".join(f"⟨{n}⟩" for n in range(1, 65)))  # every code of two digits
    assert text.back(own) == own
    assert text.fit(own).lost == 0


def test_a_text_with_brackets_or_codes_of_its_own_comes_back_as_it_was() -> None:
    own = "⟨5⟩ of <3> at t4, ⟨draft 2⟩, ⟨draft⟩, ⟨⟩, b8 and <h1>"
    said, amounts = hidden(own)
    text = Hidden(said)
    assert put_back(text.back(text.text), amounts) == own


MALAY = (
    "Saya mula kerja tahun ⟨1⟩ sebagai pengurus kewangan. Pasukan saya ada ⟨2⟩ orang. Syarikat kena beli "
    "tahun lepas, pejabat pindah ke Klang, pergi balik ⟨3⟩ kilometer setiap hari. Gaji pokok sekarang RM⟨4⟩, "
    "elaun kereta ⟨5⟩ dan elaun telefon ⟨6⟩. Bonus tahun lepas ⟨7⟩ bulan. Saya harap dapat ⟨8⟩, kalau ada "
    "saham ⟨9⟩ pun boleh. Notis ⟨10⟩ bulan, baki cuti tahunan ⟨11⟩ hari. Satu kilang bagi tawaran lisan ⟨12⟩."
)
MALAY_NOTES = (
    "- Ulang-alik ⟨3⟩ kilometer sehari, pejabat pindah ke Klang\n- Gaji pokok RM⟨4⟩\n- Elaun kereta ⟨5⟩\n"
    "- Elaun telefon ⟨6⟩\n- Bonus ⟨7⟩ bulan tahun lepas\n- Harapan gaji ⟨8⟩\n- Dengan saham ⟨9⟩\n"
    "- Notis ⟨10⟩ bulan\n- Baki cuti ⟨11⟩ hari\n- Tawaran lisan kilang ⟨12⟩\n- Pengurus kewangan sejak ⟨1⟩\n"
    "- Pasukan ⟨2⟩ orang"
)
CHINESE = (
    "我从⟨1⟩年开始做财务经理。团队有⟨2⟩个人。公司去年被收购。总部搬去新加坡。每天开车⟨3⟩公里。底薪是马币⟨4⟩。"
    "汽车津贴⟨5⟩。手机津贴⟨6⟩。去年拿了⟨7⟩个月的花红。希望可以拿到⟨8⟩。有股票的话⟨9⟩也可以考虑。"
    "通知期是⟨10⟩个月。年假还有⟨11⟩天。一家制造公司口头开价⟨12⟩。"
)
CHINESE_NOTES = (
    "- 开车每天⟨3⟩公里\n- 底薪马币⟨4⟩\n- 汽车津贴⟨5⟩\n- 手机津贴⟨6⟩\n- 花红⟨7⟩个月\n- 希望拿到⟨8⟩\n"
    "- 有股票则⟨9⟩\n- 通知期⟨10⟩个月\n- 年假⟨11⟩天\n- 制造公司开价⟨12⟩\n- 财务经理。⟨1⟩年开始\n- 团队⟨2⟩人"
)


@pytest.mark.parametrize(("said", "notes"), [(MALAY, MALAY_NOTES), (CHINESE, CHINESE_NOTES)])
def test_figures_in_malay_and_chinese_notes_stand_beside_their_words(said: str, notes: str) -> None:
    text = Hidden(said)
    right = text.fit(notes)
    assert (right.figures, right.compared, right.beside) == (12, 12, 12)
    assert text.fit(counted(notes, "")).wrong, "the AI is asked again"
    assert text.back(copied(notes, text.text)) == notes


def test_two_figures_said_together_share_the_words_round_them() -> None:
    text = Hidden("I expect ⟨1⟩ to ⟨2⟩. Then we moved to Klang, that was in ⟨3⟩.")
    assert text.fit("- Expects ⟨1⟩ to ⟨2⟩").beside == 2
    assert text.fit("- Expects ⟨3⟩").beside == 0, "no further than the figure before it"


def test_half_a_word_is_none() -> None:
    fit = Hidden("Administration ⟨1⟩, and then ⟨2⟩.").fit("- Administration ⟨1⟩, and then ⟨2⟩")
    assert (fit.compared, fit.beside) == (1, 1), "never more beside their words than compared"


def test_fewer_than_six_figures_are_not_judged() -> None:
    lines = "- Interviews\n" + "\n".join(f"- Klang ⟨{n}⟩" for n in (14, 13, 12, 11, 10))
    fit = Hidden(CALL).fit(lines)
    assert (fit.compared, fit.beside, fit.wrong) == (5, 0, False)
    assert Hidden(CALL).fit(lines + "\n- Klang ⟨9⟩").wrong


def test_a_line_that_says_nothing_of_the_call_is_not_held_against_it() -> None:
    fit = Hidden(CALL).fit("\n".join(f"- Vergütung ⟨{n}⟩\n- ⟨{n}⟩" for n in range(1, 16)))
    assert (fit.figures, fit.compared, fit.wrong) == (30, 0, False)
