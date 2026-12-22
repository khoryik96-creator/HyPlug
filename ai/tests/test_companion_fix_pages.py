"""companion.suggest_fix from several pages (1.255.0): fixes made from the pages a place was read on without
the AI, recipes, each candidate tried on every page, and how sure it is (made-up pages, fake AI)."""

from __future__ import annotations

import json
from typing import Any

from hiringplug_ai.contracts import (
    CompanionFixOutcome,
    CompanionFixSuggestedJob,
    CompanionSuggestFixJob,
    JobKind,
)
from hiringplug_ai.jobs import companion_fix
from hiringplug_ai.jobs import companion_fix_prompt as asks
from hiringplug_ai.jobs import companion_fix_table as table
from hiringplug_ai.providers import Completion, ProviderError
from hiringplug_ai.queue import ClaimedJob, FollowUp, _enqueue_args

from .test_companion_fix import FIX, FakeProvider, deps, node


def sample(kind: str, nodes: list[dict[str, Any]], ident: str = "", **over: Any) -> dict[str, Any]:
    base = {"id": ident or kind, "kind": kind, "primary": False, "nodes": nodes, "keys": [], "cut": False}
    return {**base, "found": {}, **over}


def fixed(
    samples: list[dict[str, Any]],
    keys: list[str],
    *replies: Any,
    use_ai: bool = True,
    read: str = "company_about",
    used: dict[str, Any] | None = None,
) -> tuple[CompanionFixSuggestedJob, FakeProvider]:
    """The answer for these pages (the first is asked for) and places, each with the companion's own value
    (used: the recipes of a fix in use instead)."""
    recipes = {**table.RECIPES, **(used or {})}
    samples[0]["primary"] = True
    texts = [r if isinstance(r, str) else json.dumps({"fixes": r}) for r in replies]

    class Script(FakeProvider):
        def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
            self.calls.append((system, user))
            return Completion(texts[len(self.calls) - 1], "fake-model", 900, 60)

    ai = Script(ProviderError("not used"))
    payload = {
        "fixId": FIX,
        "read": read,
        "nodes": samples[0]["nodes"],
        "samples": samples,
        "places": [{"key": k, "selectors": table.FIND[k]} for k in keys if k in table.FIND],
        "recipePlaces": [{"key": k, "recipes": recipes[k]} for k in keys if k in recipes],
        "useAi": use_ai,
    }
    out = companion_fix.run(CompanionSuggestFixJob.model_validate(payload), deps(ai))[0].payload
    assert isinstance(out, CompanionFixSuggestedJob)
    return out, ai


def summary(got: CompanionFixSuggestedJob) -> dict[str, tuple[str | None, str | None]]:
    return {
        p.key: (p.source.value if p.source else None, p.confidence.value if p.confidence else None)
        for p in got.proposals
    }


# The About page: before, its name a heading in the top card; now a paragraph marked only by LinkedIn's own
# component name, beside a side column of other companies.
def before(extra: int = 0) -> list[dict[str, Any]]:
    return [
        node("main", 0),
        node("section", 1, componentkey="pages.about.header.0000000000"),
        node("h1", 2, "Aa·6 Aa·8"),
        node("p", 2, "Aa·5 a·6 a·2"),
        *[node("p", 1, "a·4 a·9")] * extra,
    ]


def now(extra: int = 0) -> list[dict[str, Any]]:
    return [
        node("main", 0),
        node("section", 1, componentkey="pages.about.header.0000000000"),
        node("p", 2, "Aa·6 Aa·8", componentkey="pages.about.header.name"),
        node("p", 2, "Aa·5 a·6 a·2"),
        *[node("p", 1, "a·4 a·9")] * extra,
        node("aside", 1),
        node("p", 2, "Aa·9 Aa·9", componentkey="pages.similar.name"),
    ]


NAME = "about.name"
KEYS = {"keys": [NAME]}


def test_a_place_read_on_a_rescued_page_is_fixed_from_it_without_the_ai() -> None:
    got, ai = fixed(
        [
            sample("failed", now(1), "a", **KEYS),
            sample("failed", now(2), "b", **KEYS),
            sample("rescued", now(3), "c", **KEYS, found={NAME: [2]}),
            sample("worked", before(4), "d", **KEYS, found={NAME: [2]}),
        ],
        [NAME],
        use_ai=False,
    )
    assert ai.calls == []
    assert (got.inputTokens, got.outputTokens, got.model) == (0, 0, None)
    assert got.outcome == CompanionFixOutcome.proposed
    assert summary(got) == {NAME: ("seed", "high")}
    fix = got.proposals[0]
    assert fix.recipes, "a place read by recipe gets one"
    assert "pages.about.header.name" in json.dumps(companion_fix.plain(fix.recipes[0])), (
        "by LinkedIn's own name for it"
    )
    assert [(r.sample, r.kind.value, r.passed, r.found) for r in fix.results or []] == [
        ("a", "failed", True, 1),
        ("b", "failed", True, 1),
        ("c", "rescued", True, 1),
        ("d", "worked", True, 1),
    ]
    assert (fix.foundBefore, fix.foundAfter) == (0, 1)


def test_a_sure_fix_from_the_pages_costs_no_tokens_even_with_an_ai() -> None:
    got, ai = fixed(
        [
            sample("failed", now(1), "a"),
            sample("rescued", now(3), "c", found={NAME: [2]}),
            sample("worked", before(4), "d", found={NAME: [2]}),
        ],
        [NAME],
    )
    assert summary(got) == {NAME: ("seed", "high")}
    assert ai.calls == [], "the AI is asked only when the pages do not say"


RIGHT = {"recipe": {"from": "main", "steps": [{"find": '[componentkey$=".header.name"]'}]}}
TAGLINE = {"recipe": {"v": 1, "from": "main", "steps": [{"find": "section > p"}, {"nth": -1}]}}
ASIDE = {"recipe": {"v": 1, "from": "main", "steps": [{"find": "aside p"}, {"nth": 0}]}}


def test_the_ai_is_asked_when_no_page_says_how_and_its_steps_are_tried_on_each_page() -> None:
    pages = [
        sample("failed", now(1), "a", **KEYS),
        sample("failed", now(2), "b", **KEYS),
        sample("worked", before(4), "d", **KEYS, found={NAME: [2]}),
    ]
    got, ai = fixed(pages, [NAME], {NAME: [ASIDE, RIGHT]})
    assert len(ai.calls) == 1
    assert summary(got) == {NAME: ("ai", "medium")}, (
        "right on both pages, yet no page tells a name from another line: an owner looks first"
    )
    fix = got.proposals[0]
    assert companion_fix.plain((fix.recipes or [])[0]) == {"v": 1, **RIGHT["recipe"]}
    system, user = ai.calls[0]
    assert "a recipe may be used" in user
    assert "never in a side column, menu or header" in user
    look = user.split("How it looked where it was read:")[1].split("The page now")[0]
    assert "before the change" in look
    assert "<h1> Aa·6 Aa·8   <== this" in look, "how it looked where the read worked"
    assert '"textStarts"' in system


def test_a_candidate_that_reads_something_else_on_a_working_page_is_refused_and_the_ai_told_once() -> None:
    pages = [
        sample("failed", now(1), "a", **KEYS),
        sample("rescued", now(2), "b", **KEYS, found={"about.overview": [3]}),
        sample("worked", before(4), "d", **KEYS, found={NAME: [2]}),
    ]
    got, ai = fixed(pages, [NAME], {NAME: [TAGLINE, ASIDE]}, {NAME: [RIGHT]})
    assert len(ai.calls) == 2
    again = ai.calls[1][1]
    assert "Your last candidates for these were tried and refused:" in again
    assert "it found something else than was read where the read worked" in again
    assert "it found the page's side column or menu" in again
    assert (got.inputTokens, got.outputTokens) == (1800, 120), "both answers are counted"
    assert summary(got) == {NAME: ("ai", "medium")}
    got, ai = fixed(pages, [NAME], {NAME: [TAGLINE]}, {NAME: [TAGLINE]})
    assert len(ai.calls) == 2, "asked twice at most"
    assert got.outcome == CompanionFixOutcome.no_safe_fix
    assert got.check == "it found something else than was read where the read worked"


def test_the_ai_failing_keeps_what_the_pages_show() -> None:
    pages = [
        sample("failed", now(1), "a", **KEYS),
        sample("rescued", now(2), "b", **KEYS, found={NAME: [2]}),
    ]
    got, ai = fixed(pages, [NAME, "about.facts"], "I am not sure.")
    assert len(ai.calls) == 1
    assert got.outcome == CompanionFixOutcome.proposed
    assert summary(got) == {NAME: ("seed", "medium")}, "no page it worked on to check against"
    assert got.error is None


# The facts: from a list of terms to labels and values in parts of their own (above: each value over
# its label).
def facts(new: bool, extra: int = 0, *, above: bool = False) -> list[dict[str, Any]]:
    if not new:
        return [
            node("main", 0),
            node("h1", 1, "Aa·6 Aa·8"),
            node("dl", 1),
            node("dt", 2, "Industry"),
            node("dd", 2, "Aa·9 Aa·7"),
            node("dt", 2, "Company size"),
            node("dd", 2, "0·2 employees"),
            *[node("p", 1, "a·4")] * extra,
        ]
    return [
        node("main", 0),
        node("h1", 1, "Aa·6 Aa·8"),
        node("ul", 1),
        *[
            n
            for label, value in (("Industry", "Aa·9 Aa·7"), ("Company size", "0·2 employees"))
            for n in (
                node("li", 2),
                *[node("em", 3, value)] * above,
                node("strong", 3, label),
                *[node("em", 3, value)] * (not above),
            )
        ],
        *[node("p", 1, "a·4")] * extra,
    ]


def test_labels_and_their_values_get_steps_from_each_label_to_its_value() -> None:
    steps = [{"find": "strong"}, {"text": ["industry", "company size"]}]
    right = {"recipe": {"v": 1, "from": "main", "steps": steps, "value": [{"prev": "em"}]}}
    wrong = {"recipe": {**right["recipe"], "value": [{"up": "ul"}]}}
    # Each value over its label: the words after a label are the next one's, which no fix may take for its
    # own (a company size says employees, where it was read).
    worked = sample("worked", facts(False), "d", found={"about.facts": [3, 4, 5, 6]})
    pages = [
        sample("failed", facts(True, 1, above=True), "a"),
        sample("failed", facts(True, 2, above=True), "b"),
    ]
    alone, _ = fixed([*pages, worked], ["about.facts", NAME], use_ai=False)
    assert alone.outcome == CompanionFixOutcome.no_safe_fix
    answer = {"about.facts": [wrong, {"selectors": ["em"]}, right]}
    got, _ = fixed([*pages, worked], ["about.facts", NAME], answer)
    assert summary(got) == {"about.facts": ("ai", "high")}, "its labels say it is the right thing"
    fix = got.proposals[0]
    assert fix.foundAfter == 2, "two labels with their values"
    assert companion_fix.plain((fix.recipes or [])[0]) == right["recipe"]
    # Each label with its value after it, read on a rescued page or not: the pages alone show it.
    pages = [sample("failed", facts(True, 1), "a"), sample("failed", facts(True, 2), "b"), worked]
    rescued = sample("rescued", facts(True, 3), "c", found={"about.facts": [4, 5, 7, 8]})
    for shown in ([*pages, rescued], pages):
        got, ai = fixed(shown, ["about.facts"])
        assert ai.calls == []
        assert summary(got) == {"about.facts": ("seed", "high")}
    # Back to the server in the contract's own names (Python's from_ would be dropped there).
    claimed = ClaimedJob("job_1", "ten_1", "companion.suggest_fix", {}, 1, 5, None)
    sent = json.loads(_enqueue_args(claimed, FollowUp("core", JobKind.companion_fix_suggested, got))[3])
    assert sent["proposals"][0]["recipes"][0]["from"] == "main"
    assert CompanionFixSuggestedJob.model_validate(sent) == got


# LinkedIn's About page redrawn with nothing left of it: the name in a span of a header of its own, the facts
# in spans and strong text. The pages it worked on say what the name says: the company the read asked for.
def redrawn(extra: int = 0) -> list[dict[str, Any]]:
    return [
        node("main", 0),
        node("div", 1, **{"data-view-name": "organization-header"}),
        node("div", 2),
        node("span", 3, "{{company}} Aa·3", **{"class": "_k7"}),
        node("p", 2, "Aa·5 Aa·14"),
        node("h2", 1, "Overview"),
        node("p", 1, "{{company}} Aa·3 a·5 a·5 a·6 the a·9."),
        *[
            n
            for label, value in (("Industry", "Aa·5 Aa·14"), ("Company size", "0·2 employees"))
            for n in (node("div", 1), node("span", 2, label), node("strong", 2, value))
        ],
        *[node("p", 1, "a·4 a·9")] * extra,
        node("aside", 1),
        node("span", 2, "{{company}} Aa·3"),
    ]


def drawn_before() -> list[dict[str, Any]]:
    return [
        node("main", 0),
        node("div", 1, componentkey="pages.topCard.00000"),
        node("h2", 2, "{{company}} Aa·3"),
        node("dl", 1),
        node("dt", 2, "Industry"),
        node("dd", 2, "Aa·5 Aa·14"),
        node("dt", 2, "Company size"),
        node("dd", 2, "0·2 employees"),
    ]


def test_a_page_redrawn_altogether_is_fixed_from_what_it_says_without_the_ai() -> None:
    keys = [NAME, "about.facts"]
    got, _ = fixed(
        [
            sample("failed", redrawn(1), "a", keys=keys),
            sample("failed", redrawn(2), "b", keys=keys),
            sample("worked", drawn_before(), "d", keys=keys, found={NAME: [2], "about.facts": [4, 5, 6, 7]}),
        ],
        keys,
        use_ai=False,
    )
    assert summary(got) == {NAME: ("seed", "high"), "about.facts": ("seed", "high")}
    name = json.dumps(companion_fix.plain((got.proposals[0].recipes or [])[0]))
    assert "organization-header" in name, "by the header's own mark, not a class a build made up"


def test_a_page_changed_again_is_fixed_beside_the_fix_in_use_and_the_companions_own_way() -> None:
    steps = [{"find": '[data-view-name="organization-header"] span'}, {"nth": 0}]
    fix = {"v": 1, "from": "main", "steps": steps}
    again = [node("div", 1, **{"data-view-name": "org-top-card"}), node("strong", 2, "{{company}}")]
    got, _ = fixed(
        [
            sample("failed", [node("main", 0), *again, node("p", 1, "a·4")], "a", **KEYS),
            sample("failed", [node("main", 0), *again, node("p", 1, "a·6")], "b", **KEYS),
            sample("worked", redrawn(), "c", **KEYS, found={NAME: [3]}),
            sample("worked", drawn_before(), "d", **KEYS, found={NAME: [2]}),
        ],
        [NAME],
        use_ai=False,
        used={NAME: [fix]},
    )
    assert summary(got) == {NAME: ("seed", "high")}, "the companion's own way still reads the oldest page"
    recipes = [companion_fix.plain(r) for r in got.proposals[0].recipes or []]
    assert "org-top-card" in json.dumps(recipes[0])
    assert recipes[1:] == [fix], "people still shown the page before are read as they were"


def test_new_selectors_for_a_place_read_by_recipe_leave_the_companions_own_after_them() -> None:
    # They find nothing on a page drawn as before: the companion reads that one its own way.
    pages = [
        sample("failed", now(1), "a", **KEYS),
        sample("failed", now(2), "b", **KEYS),
        sample("worked", before(4), "d", **KEYS, found={NAME: [2]}),
    ]
    got, _ = fixed(pages, [NAME], {NAME: [{"selectors": ['main [componentkey="pages.about.header.name"]']}]})
    assert summary(got) == {NAME: ("ai", "medium")}, (
        "no page it finds by itself what was read on says it is sure"
    )
    assert [r.passed for r in got.proposals[0].results or []] == [True, True, True]


# A people search whose cards and names both changed: the names are looked for in the cards as fixed.
def results(new: bool, n: int = 6) -> list[dict[str, Any]]:
    card = (
        [
            node("div", 2, data_view_name="people-result", role="listitem"),
            node("p", 3),
            node("a", 4, "Aa·4 Aa·3", href="/in/*"),
            node("p", 3, "Aa·6 at {{company}}"),
            node("p", 3, "Aa·5"),
        ]
        if new
        else [
            node("li", 2, class_="reusable-search__result-container"),
            node("p", 3, "Aa·4 Aa·3"),
            node("p", 3, "Aa·6 at {{company}}", class_="entity-result__primary-subtitle"),
            node("p", 3, "Aa·5"),
        ]
    )
    return [
        node("main", 0),
        node("ul" if not new else "div", 1),
        *card * n,
        node("div", 1, role="listitem"),
        node("p", 2, "Add"),
    ]


def test_cards_are_fixed_first_and_what_is_in_them_is_looked_for_in_them() -> None:
    marked = {"hr.card": [{"selectors": ['[data-view-name="people-result"]']}]}
    title = {"hr.cardTitle": [{"selectors": ['[data-view-name="people-result"] > p:nth-of-type(2)']}]}
    pages = [sample("failed", results(True), "a"), sample("failed", results(True, 7), "b")]
    keys = ["hr.cardTitle", "hr.card", "hr.person.title"]
    got, ai = fixed(pages, keys, {**marked, **title}, read="people_search")
    assert [p.key for p in got.proposals] == ["hr.card", "hr.cardTitle"]
    assert [p.foundAfter for p in got.proposals] == [6, 6]
    assert len(ai.calls) == 1
    assert "hr.person.title" not in ai.calls[0][1].split("Places still found")[0], (
        "steps from a result cannot be said gone while the results are"
    )
    # One that needs the cards and is gone once they are found is asked about in the second question.
    keys = ["hr.card", "hr.person.name"]
    name = {"recipe": {"v": 1, "from": "scope", "steps": [{"find": 'a[href*="/in/"]'}, {"nth": 0}]}}
    got, ai = fixed(pages, keys, marked, {"hr.person.name": [name]}, read="people_search")
    assert [p.key for p in got.proposals] == ["hr.card", "hr.person.name"]
    assert "inside each hr.card, one per result" in ai.calls[1][1]


def test_a_place_the_read_does_without_where_it_works_is_not_broken() -> None:
    keys = ["hr.card", "hr.cardName"]
    pages = [
        sample("failed", results(True), "a"),
        sample("worked", results(True), "d", found={"hr.card": [2, 7, 12, 17, 22, 27]}),
    ]
    got, _ = fixed(pages, keys, {}, read="people_search", use_ai=False)
    assert [p.key for p in got.proposals] == ["hr.card"], "hr.cardName was not read there either"


def test_selectors_that_find_the_wrong_thing_now_are_left_out_of_what_is_served() -> None:
    page = [
        node("main", 0),
        node(
            "header", 1
        ),  # profile.topCard's last selector: now the page's menu, holding every name it lists
        node("nav", 2),
        node("a", 3, "Home"),
        *[node("h1", 1, "Search results"), node("h1", 1, "Jobs")],
        node("section", 1, data_view_name="profile-card"),
        node("p", 2, "Aa·4 Aa·3", data_testid="profile-name"),
    ]
    got, _ = fixed(
        [sample("failed", page, "a")],
        ["profile.name"],
        {"profile.name": [{"selectors": ['[data-testid="profile-name"]', "p.t1a2b", "section"]}]},
        read="profile",
    )
    fix = got.proposals[0]
    assert [s.root for s in fix.selectors] == ['[data-testid="profile-name"]', "[data-test-profile-name]"], (
        "h1 finds LinkedIn's own headings now: it is left out; a new one that finds nothing or a block too"
    )


def test_candidates_that_can_only_match_a_sample_or_change_too_soon() -> None:
    pages = [
        sample("failed", now(1), "a"),
        sample("failed", now(2), "b"),
        sample("worked", before(4), "d", found={NAME: [2]}),
    ]
    masked = {
        "recipe": {"v": 1, "from": "main", "steps": [{"find": '[componentkey*="0000"] > p'}, {"nth": 0}]}
    }
    words = {"recipe": {"v": 1, "from": "main", "steps": [{"find": "p"}, {"text": ["contoh logistik"]}]}}
    got, ai = fixed(pages, [NAME], {NAME: [masked, words]}, {})
    assert got.outcome == CompanionFixOutcome.no_safe_fix
    assert "a phrase not of LinkedIn's words" in ai.calls[1][1]
    assert "only the page sample has" in ai.calls[1][1]


def test_a_long_page_is_folded_and_a_cut_one_never_counts_against_a_fix() -> None:
    sent = CompanionSuggestFixJob.model_validate(
        {"fixId": FIX, "read": "people_search", "places": [], "nodes": results(True, 40)}
    )
    text = asks.outline(sent.nodes)
    assert text.count("people-result") == 3
    assert "… (37 more like the ones above)" in text
    assert "<p> Add" in text, "what follows the list is still there"
    cut = [node("main", 0), node("section", 1), node("div", 2)]
    got, _ = fixed(
        [
            sample("failed", now(1), "a"),
            sample("failed", cut, "b", cut=True),
            sample("rescued", now(3), "c", found={NAME: [2]}),
            sample("worked", before(4), "d", found={NAME: [2]}),
        ],
        [NAME],
        use_ai=False,
    )
    assert [r.sample for r in got.proposals[0].results or []] == ["a", "c", "d"]
    assert summary(got) == {NAME: ("seed", "high")}
