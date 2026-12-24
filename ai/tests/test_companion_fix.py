"""companion.suggest_fix: new selectors for the places a failed LinkedIn page's
sample shows are gone, each checked on the sample (made-up page, fake AI)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from hiringplug_ai.contracts import (
    CompanionFixOutcome,
    CompanionFixSuggestedJob,
    CompanionSuggestFixJob,
    JobKind,
)
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, companion_fix
from hiringplug_ai.jobs import companion_fix_kinds as kinds
from hiringplug_ai.jobs.companion_fix_page import Page
from hiringplug_ai.providers import Completion, ProviderError

FIX = "cfx_01jbz6w0m0k8q9x2r3s4t5v6w7"


def node(tag: str, depth: int, text: str | None = None, **attrs: str) -> dict[str, Any]:
    out: dict[str, Any] = {"tag": tag, "depth": depth}
    if attrs:
        out["attrs"] = {k.rstrip("_").replace("_", "-"): v for k, v in attrs.items()}
    if text:
        out["text"] = text
    return out


def card(n: int) -> list[dict[str, Any]]:
    return [
        node("div", 2, role="listitem", componentkey=f"SearchResults_card_{n}", class_="b9rkva"),
        node("a", 3, href="/in/*", class_="x8k2p"),
        node("p", 4, "Aa·3 Aa·6 a·5 Aa·8", class_="t1a2b"),
        node("p", 3, "Aa·6 A·2 Aa·8 at {{company}}"),
    ]


# A people search after LinkedIn's change: no more li.reusable-search__result-container, ten cards as divs.
PAGE = [
    node("main", 0, class_="b9rkva b9rjxw"),
    node("div", 1, componentkey="SearchResults_SearchResultsFilterBar", role="toolbar"),
    node("button", 2, "{{company}}", aria_label="Current companies filter"),
    node("div", 1, role="list", componentkey="SearchResults_0000000000_list"),
    *[x for n in range(10) for x in card(n)],
]
PLACES = [
    {"key": "hr.card", "selectors": ["li.reusable-search__result-container", ".entity-result"]},
    {"key": "search.primary", "selectors": ['main [role="list"]']},
]


def job(**over: Any) -> CompanionSuggestFixJob:
    base: dict[str, Any] = {"fixId": FIX, "read": "people_search", "places": PLACES, "nodes": PAGE}
    base.update(over)
    return CompanionSuggestFixJob.model_validate(base)


@dataclass
class FakeProvider:
    reply: Completion | ProviderError
    calls: list[tuple[str, str]] = field(default_factory=list)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        self.calls.append((system, user))
        if isinstance(self.reply, ProviderError):
            raise self.reply
        return self.reply


def deps(ai: FakeProvider | None) -> Deps:
    return Deps(download=lambda u, n: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=ai)


def answered(
    fixes: Any, payload: CompanionSuggestFixJob | None = None
) -> tuple[CompanionFixSuggestedJob, FakeProvider]:
    text = fixes if isinstance(fixes, str) else "```json\n" + json.dumps({"fixes": fixes}) + "\n```"
    ai = FakeProvider(Completion(text=text, model="fake-model", input_tokens=900, output_tokens=60))
    out = companion_fix.run(payload or job(), deps(ai))
    assert len(out) == 1
    assert out[0].kind == JobKind.companion_fix_suggested
    assert out[0].queue == "core"
    got = out[0].payload
    assert isinstance(got, CompanionFixSuggestedJob)
    return got, ai


def test_a_gone_place_gets_new_selectors_checked_on_the_sample_the_old_kept_before_them() -> None:
    got, ai = answered(
        {"hr.card": ['[componentkey^="SearchResults_card_"][role="listitem"]', "div.nothing-here"]}
    )
    assert got.outcome == CompanionFixOutcome.proposed
    assert [p.model_dump(mode="json", exclude_none=True) for p in got.proposals] == [
        {
            "key": "hr.card",
            # Those in use find nothing here: they stay first, a page still drawn the old way reads as before.
            "selectors": [
                "li.reusable-search__result-container",
                ".entity-result",
                '[componentkey^="SearchResults_card_"][role="listitem"]',
            ],
            "confidence": "medium",
            "source": "ai",
            "results": [{"sample": "page", "kind": "failed", "passed": True, "found": 10}],
            "foundBefore": 0,
            "foundAfter": 10,
        }
    ]
    assert (got.inputTokens, got.outputTokens, got.model) == (900, 60, "fake-model")
    _, user = ai.calls[0]
    assert "hr.card" in user
    asked, _, rest = user.partition("Places still found")
    assert "search.primary" not in asked, "only the place that finds nothing is asked about"
    assert "search.primary" in rest, "one still found is somewhere to start from"
    assert 'componentkey="SearchResults_card_0"' in user, "the AI reads the sample"


def test_suggestions_finding_nothing_or_most_of_the_page_or_unsafe_are_dropped() -> None:
    for name, sels in {
        "nothing": ["section.cards"],
        "most of the page": ["main *"],
        "unreadable": ["div[[["],
        "code": ["div{color:red}"],
        "a shape": ['p:-soup-contains("Aa·3")'],
        "not a list": "div",
    }.items():
        got, _ = answered({"hr.card": sels})
        assert got.outcome == CompanionFixOutcome.no_safe_fix, name
        assert got.proposals == [], name


def test_one_unreadable_selector_drops_the_whole_suggestion() -> None:
    got, _ = answered({"hr.card": ['[role="listitem"]', "div[[["]})
    assert got.proposals == []


def test_when_every_place_still_finds_something_the_ai_is_not_asked() -> None:
    places = [
        {"key": "search.primary", "selectors": ['[role="list"]']},
        {"key": "hr.card", "selectors": ['[role="listitem"]']},
    ]
    got, ai = answered({}, job(places=places))
    assert got.outcome == CompanionFixOutcome.nothing_missing
    assert ai.calls == [], "no AI asked, no tokens spent: a selector cannot fix it"
    assert (got.inputTokens, got.outputTokens) == (0, 0)


def test_an_id_placeholder_is_matched_by_what_is_around_it() -> None:
    page = [node("main", 0), node("div", 1, componentkey="JobDetails_AboutTheJob_0000000000")]
    places = [{"key": "job.about", "selectors": ['[componentkey="JobDetails_AboutTheJob_{id}"]']}]
    got, _ = answered({}, job(nodes=page, places=places, read="job_ad"))
    assert got.outcome == CompanionFixOutcome.nothing_missing


def test_an_ai_that_fails_or_answers_nonsense_is_said() -> None:
    ai = FakeProvider(ProviderError("the provider refused the key"))
    out = companion_fix.run(job(), deps(ai))
    got = out[0].payload
    assert isinstance(got, CompanionFixSuggestedJob)
    assert got.outcome == CompanionFixOutcome.failed
    assert got.error == "the provider refused the key"
    got, _ = answered("I am not sure.")
    assert got.outcome == CompanionFixOutcome.failed
    assert got.error == "its answer could not be read"
    off = companion_fix.run(job(), deps(None))[0].payload
    assert isinstance(off, CompanionFixSuggestedJob)
    assert off.outcome == CompanionFixOutcome.failed


def test_the_sample_rebuilt_as_a_page_keeps_its_nesting() -> None:
    soup = Page(id="p", kind="failed", nodes=job().nodes).soup
    assert len(soup.select("main > div[role=list] > div[role=listitem]")) == 10
    assert len(soup.select("div.b9rkva p.t1a2b")) == 10, "class names as classes"
    assert len(soup.select('[aria-label*="current companies" i]')) == 1


# A suggestion is checked for the right kind of thing (1.229.2): on 19 December 2026 a suggestion for Find
# HR's names found the link LinkedIn draws around each whole card, and was offered.
LOCATIONS = Path(__file__).parents[2] / "backend/internal/modules/companion/pagelocations.json"


def at(base: int, nodes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{**n, "depth": n["depth"] + base} for n in nodes]


def modern_card(first: bool) -> list[dict[str, Any]]:
    """A result as LinkedIn drew it on 19 December 2026: one link to the profile around the whole card."""
    wrapper = {"componentkey": "SearchResults_FirstResult_people"} if first else {}
    return [
        node("div", 0, class_="fcukgc", **wrapper),
        node("div", 1, role="listitem"),
        node("div", 2, class_="fcuayq"),
        node("a", 3, href="https://www.linkedin.com/in/*", componentkey="~-570b-41f9-bec9-~"),
        node("div", 4),
        node("div", 5),
        node("div", 6, "Aa·3 A·1.", class_="fcuaz2"),
        node("figure", 6, aria_hidden="true"),
        node("img", 7, alt=""),
        node("div", 6),
        node("p", 7, componentkey="~-2f72-4f87-aa22-~"),
        node("span", 8, "Aa·3 A·1.", role="link", tabindex="0"),
        node("span", 8),
        node("span", 9, "• 2nd"),
        node("div", 7),
        node("p", 8),
        node("span", 9, "{{keywords}} | Hiring Aa·13 Aa·9 | {{keywords}} @ {{company}}"),
        node("div", 7),
        node("p", 8),
        node("span", 9, "Aa·6, {{country}}"),
        node("div", 6),
        node("button", 7, aria_label="Invite Aa·3 A·1. to connect", type="button"),
        node("span", 8, "Connect"),
        node("div", 5),
        node("ul", 6, role="presentation"),
        node("li", 7),
        node("figure", 8, aria_hidden="true"),
        node("p", 6),
        node("span", 7, "13 a·5 mutual connections", role="link", tabindex="0"),
        node("hr", 2, role="presentation"),
    ]


MODERN = [
    node("div", 0, componentkey="SearchResults_SearchResultsFilterBar"),
    node("label", 1, "People", for_="f1"),
    node("label", 1, "{{company}}", for_="f2"),
    node("main", 0, id="workspace"),
    node("section", 1, aria_label="Primary content"),
    node("div", 2, role="list"),
    *[x for n in range(10) for x in at(3, modern_card(n == 0))],
]
CARDS = [
    {
        "key": "hr.card",
        "selectors": [
            '[componentkey^="SearchResults_"] [role="listitem"]',
            '[role="list"] > [role="listitem"]',
        ],
    },
    {"key": "hr.cardNested", "selectors": ['[role="list"] > * > [role="listitem"]']},
]
NAME = {"key": "hr.cardName", "selectors": ['.entity-result__title-text a[href*="/in/"]']}


def modern(*places: dict[str, Any]) -> Any:
    return job(nodes=MODERN, places=[*CARDS, *places])


def test_the_suggestion_of_19_december_the_link_around_each_whole_card_is_no_name() -> None:
    got, ai = answered(
        {
            "hr.cardName": [
                'div[role="list"] a[href*="/in/"]',
                'a[href*="/in/"]',
                '.entity-result__title-text a[href*="/in/"]',
            ]
        },
        modern(NAME),
    )
    assert got.outcome == CompanionFixOutcome.no_safe_fix
    assert got.proposals == []
    _, user = ai.calls[0]
    assert "hr.cardName (just the name, on one line: never the card or block around it)" in user, (
        "the AI is told"
    )


def test_a_place_whose_selectors_find_only_something_else_is_gone_and_the_ai_asked() -> None:
    applied = {"key": "hr.cardName", "selectors": ['a[href*="/in/"]']}  # that suggestion, had it been applied
    got, ai = answered({}, modern(applied))
    assert got.outcome == CompanionFixOutcome.no_safe_fix, "not 'nothing missing': it finds cards, not names"
    assert len(ai.calls) == 1
    assert "hr.cardName" in ai.calls[0][1]
    assert "hr.cardNested" not in ai.calls[0][1].split("Places still found")[0], (
        "the cards still are what they were"
    )


def test_a_name_of_its_own_in_each_card_and_the_cards_themselves_pass() -> None:
    # The older test page: each card's name is a link holding only the name, the title a line beside it.
    places = [
        {"key": "hr.card", "selectors": ["li.reusable-search__result-container"]},
        NAME,
        {"key": "hr.cardTitle", "selectors": [".entity-result__primary-subtitle"]},
    ]
    got, _ = answered(
        {
            "hr.cardName": ['[role="listitem"] > a[href*="/in/"]'],
            "hr.card": ['[componentkey^="SearchResults_card_"]'],
            "hr.cardTitle": ['[role="listitem"] > p'],
        },
        job(places=places),
    )
    assert got.outcome == CompanionFixOutcome.proposed
    assert {p.key: p.foundAfter for p in got.proposals} == {
        "hr.card": 10,
        "hr.cardName": 10,
        "hr.cardTitle": 10,
    }
    assert got.proposals[0].key == "hr.card", "the cards first: the names are checked to be in them"


def test_each_kind_refuses_something_else() -> None:
    title = {"key": "hr.cardTitle", "selectors": [".entity-result__primary-subtitle"]}
    for name, place, sels in [
        ("a card that is the whole list", {"key": "hr.card", "selectors": ["li.x"]}, ['[role="list"]']),
        (
            "cards inside cards",
            {"key": "hr.card", "selectors": ["li.x"]},
            ['[role="listitem"], [role="listitem"] > a'],
        ),
        ("two lines in a card", title, ['[role="listitem"] p']),
        ("a line outside the cards", title, ["main > div > p"]),
        (
            "a region found ten times",
            {"key": "search.primary", "selectors": [".gone"]},
            ['[role="listitem"]'],
        ),
        (
            "a list item around a button",
            {"key": "profile.publicLink", "selectors": [".gone"]},
            ["li"],
        ),
        (
            "a name that is no link to a profile",
            {"key": "hr.cardName", "selectors": ['.x a[href*="/in/"]']},
            ['[role="listitem"] p'],
        ),
    ]:
        page = [
            *job().model_dump()["nodes"],
            node("div", 0),
            node("ul", 1),
            node("li", 2),
            node("button", 3, "Next"),
            node("label", 1, "Add a location"),
        ]
        page = [{k: v for k, v in n.items() if v is not None} for n in page]
        cards = [] if place["key"] == "hr.card" else [{"key": "hr.card", "selectors": ['[role="listitem"]']}]
        got, _ = answered({place["key"]: sels}, job(nodes=page, places=[*cards, place]))
        assert got.proposals == [], name
        assert got.outcome == CompanionFixOutcome.no_safe_fix, name


def test_a_control_of_its_kind_passes_and_what_the_companion_clicks_is_never_asked_about() -> None:
    page = [
        node("main", 0),
        node("nav", 1),
        node("button", 2, "2", aria_label="Page 2"),
        node("a", 1, "Public profile", href="/in/*"),
    ]
    pinned = [
        {"key": "search.pageButton", "selectors": ["ul button.gone"]},
        {"key": "hr.locationField", "selectors": ["input.gone"]},
        {"key": "messages.fileButton", "selectors": ["button.gone"]},
    ]
    got, ai = answered(
        {
            "profile.publicLink": ['nav ~ a[href*="/in/"]'],
            "search.pageButton": ['button[aria-label^="Page "]'],
        },
        job(nodes=page, places=[{"key": "profile.publicLink", "selectors": ["a.gone"]}, *pinned]),
    )
    assert [p.key for p in got.proposals] == ["profile.publicLink"], "nothing that is pressed is ever changed"
    assert not any(str(p["key"]) in ai.calls[0][1] for p in pinned), "nor named to the AI"
    got, ai = answered({}, job(nodes=page, places=pinned))
    assert (got.outcome, ai.calls) == (CompanionFixOutcome.nothing_missing, [])


def test_every_page_location_has_a_kind_and_each_kind_is_explained() -> None:
    table = json.loads(LOCATIONS.read_text(encoding="utf-8"))
    assert sorted({**table["find"], **table["recipes"]}) == sorted(kinds.KINDS)
    for key in kinds.KINDS:
        assert kinds.kind_of(key) == "any" or kinds.says(key), key
    for key, parents in kinds.PARENTS.items():
        assert kinds.kind_of(key) in ("name", "line") or key == "hr.person.link", key
        assert all(kinds.kind_of(p) == "card" for p in parents), key


def test_a_link_to_a_profile_stays_one_whatever_else_changes() -> None:
    assert kinds.link_of(['.entity-result__title-text a[href*="/in/"]']) == "/in/"
    assert kinds.link_of(['a[href*="/in/"]', '[data-x] a[href^="/in/"]']) == "/in/"
    assert kinds.link_of(["h1", '[data-x] a[href*="/in/"]']) == "", "not all of them: no rule"
    assert kinds.link_of(['a[href*="messaging-attachment"]']) == "", "a link a sample does not keep"
    assert kinds.link_of(["li.reusable-search__result-container"]) == "", "a tag changes freely (li to div)"
    assert kinds.link_of(['[aria-label="a > b"] a[href*="/company/"], x a[href*="/company/"]']) == "/company/"
