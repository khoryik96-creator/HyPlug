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


def test_the_role_asked_for_is_kept_with_its_level_and_none_for_a_skill() -> None:
    _, offers = bola_actions.split(
        'DO search | "business analyst" OR "business analysts" | | Business analysts | | business analyst\n'
        'DO search | "head of finance" | Penang | Heads of finance | Q1 Finance | "Head of  Finance"'
    )
    assert [o.search.role for o in offers if o.search] == ["business analyst", "Head of Finance"]
    assert [o.folder for o in offers] == [None, "Q1 Finance"]
    _, offers = bola_actions.split(
        'DO search | accountant OR "finance manager" | | Finance people | | accountant or finance manager'
    )
    assert [o.search.role for o in offers if o.search] == ["accountant or finance manager"]
    _, offers = bola_actions.split(
        "DO search | snowflake AND dbt | | Snowflake, dbt | |\nDO search | snowflake | | Snowflake | | none"
    )
    assert [(o.search.boolean, o.search.role) for o in offers if o.search] == [
        ("snowflake AND dbt", None),
        ("snowflake", None),
    ]


def test_an_answer_that_leaves_the_role_out_still_searches() -> None:
    _, offers = bola_actions.split('DO search | "business analyst" | | Business analysts |')
    [o] = offers
    assert o.search == AssistantSearch(boolean='"business analyst"')


def test_a_long_role_is_cut_and_a_dash_is_none() -> None:
    assert bola_search.clean_role("analyst " * 40) == ("analyst " * 40)[: bola_search.MAX_ROLE].strip()
    assert [bola_search.clean_role(t) for t in ("-", "N/A", " None. ", "")] == ["", "", "", ""]


def test_a_boolean_the_search_would_refuse_is_mended() -> None:
    assert bola_search.clean_boolean('`("data engineer" OR snowflake`') == '("data engineer" OR snowflake)'
    assert (
        bola_search.clean_boolean('  "data   engineer"  AND  snowflake ') == '"data engineer" AND snowflake'
    )
    assert bola_search.clean_boolean("a) AND (b") == "a AND (b)"
    assert len(bola_search.clean_boolean("x " * 900)) <= bola_search.MAX_BOOLEAN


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
    assert "accepts for them, at the same level" in system
    system = " ".join(system.split())
    assert "the role they are wanted for" in system
    assert "never a higher or lower one" in system
    # Two jobs at once are both the role, and a short form is written in full.
    assert "two of them joined by or when two jobs were asked for" in system
    assert "an HR exec an HR executive" in system
    assert "never name, count or list the candidates yourself" in system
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
