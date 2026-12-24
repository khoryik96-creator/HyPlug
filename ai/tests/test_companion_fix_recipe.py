"""Find recipes on the AI worker: checked and tried by the companion's and the server's own rules (the cases
all three share, made-up pages), and the worker's copies of the server's tables equal to them."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from hiringplug_ai.contracts import CompanionFindRecipe, CompanionSampleNode
from hiringplug_ai.jobs import companion_fix_recipe as recipe
from hiringplug_ai.jobs import companion_fix_table as table
from hiringplug_ai.jobs.companion_fix_page import Page, allowed, real
from hiringplug_ai.jobs.companion_fix_scored import ONLY_A_SAMPLE, unusable

ROOT = Path(__file__).parents[2]
SERVER = ROOT / "backend/internal/modules/companion"
JOBS = ROOT / "ai/src/hiringplug_ai/jobs"
CASES: list[dict[str, Any]] = json.loads((SERVER / "testdata/recipecases.json").read_text(encoding="utf-8"))[
    "cases"
]


def page(nodes: list[dict[str, Any]]) -> Page:
    return Page(id="p", kind="failed", nodes=[CompanionSampleNode.model_validate(n) for n in nodes])


@pytest.mark.parametrize("case", [c for c in CASES if "expected" in c], ids=lambda c: c["name"])
def test_each_operation_finds_what_it_says(case: dict[str, Any]) -> None:
    on = page(case["nodes"])
    scope = on.els[case["scope"]] if "scope" in case else None
    pairs = case.get("pairs", False)
    assert recipe.valid(case["recipe"], pairs=pairs) == ""
    found = recipe.run(on, case["recipe"], scope)
    if not pairs:
        assert [on.at[id(el)] for el in found] == case["expected"]
        return
    got = []
    for label in found:
        value = recipe.value(on, case["recipe"], label, scope)
        got.append([on.at[id(label)], on.at[id(value)] if value is not None else -1])
    assert got == case["expected"]


@pytest.mark.parametrize("case", [c for c in CASES if "expected" not in c], ids=lambda c: c["name"])
def test_a_recipe_the_companion_cannot_take_is_refused_with_why(case: dict[str, Any]) -> None:
    assert recipe.valid(case["recipe"]) == ("skip" if case.get("skip") else case["invalid"])


def test_the_worker_offers_only_values_the_server_and_the_companion_take() -> None:
    shared = json.loads((SERVER / "testdata/healcases.json").read_text(encoding="utf-8"))["values"]
    tested = 0
    for case in shared:
        value, key = case["value"], case["key"]
        # A worker's own answer is of one kind and never that long (companion_fix_score.py cuts it).
        if key not in table.PLACES or len(value) > 1 or len(value.get("selectors", ())) > 12:
            continue
        new = value.get("recipes") or value.get("selectors") or []
        why = unusable(key, new)
        assert (why in ("", ONLY_A_SAMPLE)) == case["ok"], f"{case['name']}: {why}"
        tested += 1
    assert tested >= 28


def test_the_shared_cases_cover_every_operation() -> None:
    used = {
        k
        for c in CASES
        if "expected" in c
        for step in [*c["recipe"]["steps"], *c["recipe"].get("value", [])]
        for k in step
    }
    assert used - {"max"} == set(recipe.OPS)


def test_a_recipe_that_ever_holds_too_much_finds_nothing() -> None:
    nodes = [{"tag": "main", "depth": 0}, *[{"tag": "p", "depth": 1, "text": "Industry"}] * 1200]
    twice = {"v": 1, "from": "main", "steps": [{"find": "p"}, {"up": "main"}, {"find": "p"}]}
    assert len(recipe.run(page(nodes), twice)) == 1200
    most = recipe.MAX_WORKING
    try:
        recipe.MAX_WORKING = 1000
        assert recipe.run(page(nodes), twice) == []
    finally:
        recipe.MAX_WORKING = most


def test_the_workers_tables_are_the_servers() -> None:
    for name in ("pagelocations", "samplewords"):
        mine, theirs = JOBS / f"companion_{name}.json", SERVER / f"{name}.json"
        assert mine.read_bytes() == theirs.read_bytes(), f"copy {theirs} to {mine}"
    for key, recipes in table.RECIPES.items():
        for r in recipes:
            assert recipe.valid(r, pairs=table.place(key)["mode"] == "pairs") == "", key
            sent = CompanionFindRecipe.model_validate(r).model_dump(
                mode="json", by_alias=True, exclude_none=True
            )
            assert sent == r, "a job carries a recipe unchanged"


def test_whose_words_are_whose() -> None:
    for word in ("Overview", "industry", "2021", "May", "(mos)", "·", "0·4"):
        assert table.linkedins(word), word
    for word in ("Aa·5", "{{company}}", "Contoh", "a·3"):
        assert not table.linkedins(word), word
    assert table.phrase("company size")
    assert not table.phrase("contoh logistik")
    assert not table.phrase("a b c d e")


def test_a_selector_only_a_sample_could_match_is_known() -> None:
    for s in (
        '[componentkey="~-2f72-4f87-aa22-~"]',
        '[componentkey="SearchResults_0000000000_list"]',
        'a[href="/in/*"]',
        "[data-id=0000]",
    ):
        assert not real(s), s
    for s in ('a[href*="/in/"]', '[componentkey^="SearchResults_"] ~ p', '[aria-label="Page 2"]', "h1"):
        assert real(s), s
    for s in ('p:-soup-contains("Industry")', "p:contains(x)", "[role!=list]", "[hidden]"):
        assert not allowed(s), f"{s}: no browser reads it, or it is only a sample's"
