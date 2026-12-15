"""companion.suggest_fix: new selectors for the places a failed LinkedIn page's
sample shows are gone, each checked on the sample (made-up page, fake AI)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from hiringplug_ai.contracts import (
    CompanionFixOutcome,
    CompanionFixSuggestedJob,
    CompanionSuggestFixJob,
    JobKind,
)
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, companion_fix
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
    {
        "key": "hr.toolbar",
        "selectors": ['[componentkey="SearchResults_SearchResultsFilterBar"]', '[role="toolbar"]'],
    },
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


def test_a_gone_place_gets_new_selectors_checked_on_the_sample_the_old_kept_after_them() -> None:
    got, ai = answered(
        {"hr.card": ['[componentkey^="SearchResults_card_"][role="listitem"]', "div.nothing-here"]}
    )
    assert got.outcome == CompanionFixOutcome.proposed
    assert [p.model_dump() for p in got.proposals] == [
        {
            "key": "hr.card",
            "selectors": [
                '[componentkey^="SearchResults_card_"][role="listitem"]',
                "li.reusable-search__result-container",
                ".entity-result",
            ],
            "foundBefore": 0,
            "foundAfter": 10,
        }
    ]
    assert (got.inputTokens, got.outputTokens, got.model) == (900, 60, "fake-model")
    _, user = ai.calls[0]
    assert "hr.card" in user
    assert "hr.toolbar" not in user, "only the place that finds nothing is asked about"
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
        {"key": "hr.toolbar", "selectors": ['[role="toolbar"]']},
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
    soup = companion_fix.soup_of(job().nodes)
    assert len(soup.select("main > div[role=list] > div[role=listitem]")) == 10
    assert len(soup.select("div.b9rkva p.t1a2b")) == 10, "class names as classes"
    assert len(soup.select('[aria-label*="current companies" i]')) == 1
