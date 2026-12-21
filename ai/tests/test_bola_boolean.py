"""Bola's boolean is one HyPlug's search reads (1.250.0).

The examples are shared with Go: backend/internal/platform/boolsearch tests
that the search reads each cleaned one (TestTheBooleansBolaWritesAreReadBySearch)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from hiringplug_ai.jobs import bola_boolean, bola_search

SHARED = Path(__file__).resolve().parents[2] / "backend" / "internal" / "platform" / "boolsearch"
CASES = json.loads((SHARED / "testdata" / "bola_cleaned.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", CASES, ids=[c["why"] for c in CASES])
def test_each_awkward_boolean_is_cleaned_as_the_search_reads_it(case: dict[str, str]) -> None:
    assert bola_search.clean_boolean(case["in"]) == case["out"]


def test_curly_quotes_count_as_straight_ones() -> None:
    assert bola_boolean.clean('\u201cdata engineer" AND snowflake') == '"data engineer" AND snowflake'


def test_the_cut_is_between_words_and_never_leaves_an_operator() -> None:
    long = " AND ".join(
        f'"senior data platform engineer number {i} with snowflake experience"' for i in range(20)
    )
    out = bola_boolean.clean(long)
    assert len(out) <= bola_boolean.MAX_CHARS
    assert out.endswith('experience"')
    assert not out.endswith("AND")


def test_at_most_the_words_the_search_reads() -> None:
    out = bola_boolean.clean(" ".join(f"w{i}" for i in range(60)))
    assert out.split() == [f"w{i}" for i in range(bola_boolean.MAX_TERMS)]


def test_empty_brackets_and_lone_operators_are_left_out() -> None:
    assert bola_boolean.clean('OR "data engineer" AND () snowflake NOT') == '"data engineer" AND snowflake'
    assert bola_boolean.clean("AND OR NOT ( )") == ""


def test_a_boolean_it_reads_as_written_stays_as_written() -> None:
    text = '("data engineer" OR "data engineering") AND snowflake NOT intern* AND sap NEAR/3 fico'
    assert bola_boolean.clean(text) == text
