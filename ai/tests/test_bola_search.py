from __future__ import annotations

from hiringplug_ai.contracts import AssistantActionKind, AssistantSearch
from hiringplug_ai.jobs import assistant_ask, bola_actions, bola_parts, bola_search
from hiringplug_ai.providers import Completion

from .test_assistant import FakeProvider, deps, result
from .test_bola_actions import PAGE, chat


def test_find_data_engineers_with_snowflake_becomes_a_search_offer() -> None:
    text, offers = bola_actions.split(
        "I searched HyPlug for data engineers who know Snowflake.\n"
        'DO search | ("data engineer" OR "data engineering") AND snowflake | | Data engineers - Snowflake |'
    )
    assert text == "I searched HyPlug for data engineers who know Snowflake."
    [o] = offers
    assert o.kind == AssistantActionKind.search
    assert o.label == ""
    assert o.text == "Data engineers - Snowflake"
    assert o.search == AssistantSearch(boolean='("data engineer" OR "data engineering") AND snowflake')
    assert o.folder is None


def test_a_place_and_a_folder_named_are_kept() -> None:
    _, offers = bola_actions.split(
        "Searching for SAP FICO consultants in Penang; years of experience are not searched.\n"
        '- DO search | "SAP FICO" AND (consultant OR analyst) | Penang | SAP FICO consultants - Penang |\n'
        'do Search | "finance controller" OR "financial controller" | | Finance controllers | Q1 Finance'
    )
    assert [(o.search, o.text, o.folder) for o in offers] == [
        (
            AssistantSearch(boolean='"SAP FICO" AND (consultant OR analyst)', location="Penang"),
            "SAP FICO consultants - Penang",
            None,
        ),
        (
            AssistantSearch(boolean='"finance controller" OR "financial controller"'),
            "Finance controllers",
            "Q1 Finance",
        ),
    ]


def test_a_boolean_the_search_would_refuse_becomes_its_words() -> None:
    assert bola_search.clean_boolean('`("data engineer" OR snowflake`') == "data engineer OR snowflake"
    assert (
        bola_search.clean_boolean('  "data   engineer"  AND  snowflake ') == '"data engineer" AND snowflake'
    )
    assert bola_search.clean_boolean("a) AND (b") == "a AND b"
    assert len(bola_search.clean_boolean("x " * 900)) <= bola_search.MAX_BOOLEAN
    cut = "a " * 497 + '"data engineer"'  # the limit cuts inside the quotes
    assert bola_search.clean_boolean(cut).endswith("a a data"), "its words, not nothing"


def test_a_search_with_nothing_to_search_by_is_left_out() -> None:
    _, offers = bola_actions.split("Hmm.\nDO search |  |  | Nothing |\nDO search")
    assert offers == []


def test_add_a_candidate_to_that_folder_is_a_folder_offer() -> None:
    text, offers = bola_actions.split(
        "I can add Candidate 3 to that folder.\n"
        "DO folder | Candidate 3 | Data engineers - Snowflake\n"
        "DO folder | Candidate 4 |\n"
        "DO folder | Arif Rahman | named, not labelled"
    )
    assert text == "I can add Candidate 3 to that folder."
    assert [(o.kind, o.label, o.folder) for o in offers] == [
        (AssistantActionKind.folder, "Candidate 3", "Data engineers - Snowflake"),
        (AssistantActionKind.folder, "Candidate 4", None),
    ]


def test_bola_is_told_how_to_write_a_search_and_never_to_list_or_save_itself() -> None:
    system = assistant_ask.system_for(chat("find data engineers with Snowflake"))
    assert "DO search |" in system
    assert "DO folder | Candidate 3 |" in system
    assert "no filter for years of experience" in system
    assert "never name, count or list the\ncandidates yourself" in system
    assert "DO search" not in assistant_ask.system_for(chat("find data engineers", [PAGE])), (
        "beside a page: no cards"
    )


def test_a_search_offer_goes_to_go_and_never_shows_in_the_answer() -> None:
    ai = FakeProvider(
        Completion(
            text=(
                "Searching HyPlug for data engineers with Snowflake.\n"
                "DO search | data engineer* AND snowflake | | Data engineers - Snowflake |"
            ),
            model="m",
            input_tokens=10,
            output_tokens=5,
        )
    )
    out = result(assistant_ask.run(chat("find data engineers with Snowflake"), deps(ai)))
    assert out.answer == "Searching HyPlug for data engineers with Snowflake."
    assert out.actions is not None
    [o] = out.actions
    assert o.kind == AssistantActionKind.search
    assert o.search is not None
    assert o.search.boolean == "data engineer* AND snowflake"
    assert "DO search" not in bola_parts.shown("Searching.\nDO search | snowflake | | S |\n")
