"""The JSON object in an AI's answer (providers/answers.py): read whatever
stands around it, never guessed. The shapes are those a real model wrote on
made-up calls; what each job makes of them is in test_job_answers.py."""

from __future__ import annotations

import json

import pytest

from hiringplug_ai.cvstudio import answer_json
from hiringplug_ai.providers.answers import UnreadableAnswerError, read_object

ANSWER = {"titles": ["Finance Manager", "Accountant"], "keywords": ["MFRS"]}
SAID = json.dumps(ANSWER)
PART = '{"titles": ["Finance Manager", "Accountant"]}'  # closed before its keywords


@pytest.mark.parametrize(
    "text",
    [
        SAID,
        SAID + "}",
        SAID + "\n}\n}",
        SAID + "'}",
        f"```json\n{SAID}}}\n```",
        f"Here it is:\n{SAID}\nShall I add more? {{company}} pays well.",
        # Words before it with a bracket, an unfinished try or an object that is not the answer.
        f"For {{company}}, as {{titles, keywords}}: {SAID}",
        f'As {{"titles": [...], "keywords": [...]}}:\n{SAID}',
        f'{{"thinking": "Finance"}}\n{SAID}',
        f'{{"titles": ["Finance Manager"\n{SAID}',
        # A tool's call left in the answer, once with the answer in it again.
        f'{SAID}</parameter>\n<parameter name="keep" string="true">{{"a": 1}}</parameter>',
        f"{SAID}</parameter>\n<parameter>{SAID}</parameter>",
        # Closed too early: its other keys stand after the end.
        PART + ', "keywords": ["MFRS"]}',
        PART + '},\n"keywords": ["MFRS"]}',
        PART + '\n"keywords": ["MFRS"]}',
    ],
)
def test_the_answer_is_read_whatever_stands_around_it(text: str) -> None:
    assert read_object(text, "titles", "keywords") == ANSWER


def test_keys_nobody_asked_for_after_the_end_change_nothing_said_before_it() -> None:
    for note in ("", "Titles for a bank."):
        assert read_object(f'{SAID}, "titles_note": "{note}"}}', *ANSWER) == {**ANSWER, "titles_note": note}
    assert read_object(SAID + ', "titles": []}', *ANSWER) == ANSWER, "what it said before its end stands"


def test_a_key_of_the_ais_own_is_no_harm_where_no_inner_part_can_have_lost_it() -> None:
    noted = SAID[:-1] + ', "note": "For a bank."}'
    assert read_object(noted + "}", *ANSWER) == {**ANSWER, "note": "For a bank."}
    inner = '{"titles": {"first": "Finance Manager"}, "note": "For a bank."}'
    assert read_object(inner, *ANSWER) == {"titles": {"first": "Finance Manager"}, "note": "For a bank."}
    assert answer_json(inner + "}", *ANSWER) is None, "a note, or the rest of the titles: not known"


def test_a_line_break_written_as_it_is_is_a_line_break() -> None:
    assert read_object('{"other": "- Has a cat.\n- Likes tea."}') == {"other": "- Has a cat.\n- Likes tea."}


@pytest.mark.parametrize(
    "text",
    [
        "Finance Manager, Accountant",
        "",
        SAID[:-1],
        '{"titles": ["Finance Manager"], "keywords": ["MFRS", {"word": "SAP"}, {"wo',
        '{"titles": ["Finance Manager" "Accountant"], "keywords": [{"word": "SAP"}]}',
        "{'titles': [{\"word\": \"SAP\"}], 'keywords': []}",
        PART + ', "keywords": ["MF',
        PART + ', "',
        f'{{"titles": ["Finance Manager", {SAID}',
        # Two answers, or one in two halves: which is meant is not known.
        SAID + "\nOr better:\n" + '{"titles": ["Controller"], "keywords": []}',
        f'[{SAID}, {{"titles": ["Controller"], "keywords": []}}]',
        PART + '\n{"keywords": ["MFRS"]}',
        '{"keywords": ["MFRS"]}\n' + PART,
        PART + '\n{"keywords": ["MF',
        # Closed in the middle: of a list, or of an inner part, whose rest is not the answer's own.
        '{"titles": [{"title": "Finance Manager"}]}, {"title": "Accountant"}]}',
        '{"titles": [{"title": "Finance Manager"}]} {"title": "Accountant"}], "keywords": []}',
        '{"titles": {"first": "Finance Manager"}}, "second": "Accountant"}, "keywords": []}',
        '{"titles": {"first": "Finance Manager"}}, "second": "Accountant"}}',
        '{"titles": {"first": "Finance Manager"}, "second": "Accountant"}, "keywords": []}',
        '{"keywords": [], "titles": {"first": "Finance Manager"}, "second": "Accountant"}}',
        # Its start stands outside: its first bracket is missing, or one more stands in it.
        '"titles": {"first": "Finance Manager"}, "keywords": []}',
        '"keywords": ["MFRS"], "titles": [{"title": "Finance Manager"}]',
        '{"keywords": ["MFRS"], {"titles": ["Finance Manager", "Accountant"]}',
        PART + ",\n",
        '{"titles": ' + "[" * 100_000,
        '{"titles": ' + "9" * 5_000 + "}",
    ],
)
def test_what_is_not_whole_or_not_clear_is_never_guessed(text: str) -> None:
    with pytest.raises(UnreadableAnswerError):
        read_object(text, "titles", "keywords")
    assert answer_json(text, "titles", "keywords") is None


def test_no_beginning_of_an_answer_passes_for_the_whole() -> None:
    for end in range(len(SAID)):
        with pytest.raises(UnreadableAnswerError):
            read_object(SAID[:end], "titles", "keywords")


def test_an_object_with_none_of_the_names_is_given_to_the_job_to_look_at() -> None:
    assert read_object('{"summary": "x"}', "titles", "keywords") == {"summary": "x"}
    assert read_object("{}", "titles") == {}
