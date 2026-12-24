"""What the AI wrote for dictation.sort is never dropped in silence
(dictation_sort_answer.py, 1.261.10): these are a recruiter's notes, and a line
in the wrong box is better than a line lost. Made-up calls and people."""

from __future__ import annotations

import pytest

from hiringplug_ai.contracts import DictationSortedJob, DictationSortJob
from hiringplug_ai.jobs import dictation_sort
from hiringplug_ai.providers import Completion

from .test_dictation_sort import SORT, FakeProvider, answer, deps

# As the app sends them (web/src/components/callSorting.ts).
SECTIONS = [
    {"key": "rfl", "label": "RFL"},
    {"key": "lf", "label": "LF"},
    {"key": "current_salary", "label": "CS (current salary: pay, allowances, bonus, increments)"},
    {"key": "notice_period", "label": "NP (notice period)"},
]


def sort(said: str, kind: str = "call") -> DictationSortedJob:
    asked = DictationSortJob.model_validate(
        {
            "sortId": SORT,
            "text": "Dana Lim is on ⟨1⟩ at Bluewater Logistics. Notice ⟨2⟩ months.",
            "kind": kind,
            "sections": [] if kind == "note" else SECTIONS,
        }
    )
    ai = FakeProvider(Completion(text=said, model="m", input_tokens=300, output_tokens=90))
    return answer(dictation_sort.run(asked, deps(ai)))


@pytest.mark.parametrize(
    ("said", "boxes", "other"),
    [
        pytest.param(
            '{"sections": {"rfl": "- No growth.", "other": "- Has a cat."}}',
            {"rfl": "- No growth."},
            "- Has a cat.",
            id="other written inside the sections",
        ),
        pytest.param(
            '{"sections": {"rfl": ["- No growth.", "- Long hours."]}, "other": ["- Has a cat."]}',
            {"rfl": "- No growth.\n- Long hours."},
            "- Has a cat.",
            id="a list of points",
        ),
        pytest.param(
            '{"sections": {"rfl": "- No growth.", "Team": "- Leads ⟨2⟩ people."}, "note": "Nothing on LF."}',
            {"rfl": "- No growth."},
            "- Leads ⟨2⟩ people.\nNothing on LF.",
            id="a section and a key of the AI's own",
        ),
        pytest.param(
            '{"sections": {"Team of ⟨2⟩": "- Leads them.", "Notes": "- Drives."}, "Can travel": true}',
            {},
            "Team of ⟨2⟩\n- Leads them.\n- Drives.\nCan travel\ntrue",
            id="a heading that says something itself",
        ),
        pytest.param(
            '{"sections": {"rfl": "- No growth.",\n"- Long hours."}, "other": "- Has a cat.", "- Drives." }',
            {"rfl": "- No growth.\n- Long hours."},
            "- Has a cat.\n- Drives.",
            id="a point that lost its key",
        ),
        pytest.param(
            '{"sections": {"rfl": "- No growth.", "- Long hours.": ""}, "- Drives.": "- Has a cat."}',
            {"rfl": "- No growth.\n- Long hours."},
            "- Drives.\n- Has a cat.",
            id="a point standing as a key",
        ),
        pytest.param(
            '{"sections": {"rfl": "- No growth.", "rfl": "- Long hours."}, "other": "", "other": "- Tea."}',
            {"rfl": "- No growth.\n- Long hours."},
            "- Tea.",
            id="a key written twice",
        ),
        pytest.param(
            '{"sections": {"RFL": "- No growth.", "NP": "- ⟨2⟩ months.", "Current salary": "- Basic ⟨1⟩."}}',
            {"rfl": "- No growth.", "notice_period": "- ⟨2⟩ months.", "current_salary": "- Basic ⟨1⟩."},
            None,
            id="a section by its name on the page",
        ),
        pytest.param(
            '{"sections": {"rfl": "- No growth."}}, "lf": "- New team."}, "other": "- Drives."}, "note": ""}',
            {"rfl": "- No growth.", "lf": "- New team."},
            "- Drives.",
            id="closed too early, twice",
        ),
        pytest.param(
            '{"sections": {"rfl": "- No growth."}}\nAnd the rest:\n{"sections": {"lf": "- A bigger team."}}',
            {"rfl": "- No growth.", "lf": "- A bigger team."},
            None,
            id="in two halves",
        ),
        pytest.param(
            '{"sections": {"rfl": "- No growth.\n- Long hours."}, "other": "- Has a cat."}}',
            {"rfl": "- No growth.\n- Long hours."},
            "- Has a cat.",
            id="a bracket too many",
        ),
    ],
)
def test_every_line_the_ai_wrote_is_kept(said: str, boxes: dict[str, str], other: str | None) -> None:
    got = sort(said)
    assert ({s.key: s.text for s in got.sections}, got.other, got.error) == (boxes, other, None)


def test_a_note_under_headings_of_the_ais_own_is_a_note() -> None:
    """Seen on the real provider: the whole note came back empty."""
    got = sort(
        '{"sections": {"Background": "- With Bluewater Logistics.", "Notice": "- ⟨2⟩ months."}, "other": ""}',
        kind="note",
    )
    assert (got.sections, got.other) == ([], "- With Bluewater Logistics.\n- ⟨2⟩ months.")


def test_a_number_that_is_no_text_is_left_out() -> None:
    """The notes' numbers are placeholders: one written bare is the AI's own."""
    got = sort('{"sections": {"rfl": "- No growth.", "notice_period": 3}, "other": null, "drop": [4, 5]}')
    assert ([(s.key, s.text) for s in got.sections], got.other) == ([("rfl", "- No growth.")], None)


def test_a_long_answer_is_never_cut() -> None:
    line = "- " + "word " * 60
    got = sort('{"sections": {"rfl": "' + "\\n".join(f"{line}{n}." for n in range(80)) + '"}, "other": ""}')
    assert len(got.sections[0].text) > 20_000
    assert got.sections[0].text.endswith("79.")


@pytest.mark.parametrize(
    "said",
    [
        '{"sections": {"rfl": "- No growth."}, "other": "- Has a c',
        '{"sections": {"rfl": "- No growth."}, "other": "- Has a cat."',
        '{"sections": {"rfl": "- No growth."}}, "other": "- Has a c',
        '{"sections": {"rfl": "- No growth.", "- Long ho',
        '{"sections": {"rfl": "- No growth."}}\n{"sections": {"lf": "- A big',
        '{"sections": {"rfl": - No growth.}}',
    ],
)
def test_a_cut_off_or_broken_answer_is_still_an_error(said: str) -> None:
    got = sort(said)
    assert got.error == "The AI's answer could not be read: the notes stay as spoken."
    assert (got.sections, got.other) == ([], None)
