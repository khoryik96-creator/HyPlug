"""companion.suggest_fix: telling the right thing from another beside it (1.264.0). LinkedIn moves a result's
lines about, a search has one result, a job ad is three lines long, and other links stand beside the results
(made-up pages, fake AI)."""

from __future__ import annotations

import json
from typing import Any

import pytest

from hiringplug_ai.contracts import CompanionFixOutcome, CompanionSampleNode, CompanionSuggestFixJob
from hiringplug_ai.jobs import companion_fix
from hiringplug_ai.jobs import companion_fix_table as table
from hiringplug_ai.jobs.companion_fix_expect import problem
from hiringplug_ai.jobs.companion_fix_page import Page

from .test_companion_fix import FIX, node
from .test_companion_fix_pages import fixed, sample, summary

COMPANY = "https://www.linkedin.com/company/*"
JOB = "https://www.linkedin.com/jobs/view/*"
Nodes = list[dict[str, Any]]


def fixing_of(read: str, pages: list[dict[str, Any]], keys: list[str]) -> companion_fix.Fixing:
    pages[0]["primary"] = True
    places = [{"key": k, "selectors": table.FIND[k]} for k in keys]
    job = {"fixId": FIX, "read": read, "nodes": pages[0]["nodes"], "samples": pages, "places": places}
    return companion_fix.Fixing(CompanionSuggestFixJob.model_validate(job))


# ---- a result's lines, moved about

WAS = {"company": "job-card-container__primary-description", "town": "job-card-container__metadata-item"}


def job_cards(n: int, order: tuple[str, ...], *, new: bool, town: str, extra: int = 0) -> Nodes:
    """A job search: each result its title (a link), then these lines, their marks gone when new."""
    says = {"company": "Aa·9 Aa·9", "town": town, "badge": "Easy Apply"}
    out = [node("main", 0), node("ul", 1, class_="jobs-search-results-list")]
    for _ in range(n):
        out.append(node("li", 2, class_="job-card-container"))
        out.append(node("a", 3, "Aa·7 Aa·7", href=JOB, class_="job-card-list__title"))
        out += [node("p", 3, says[o], **({} if new or o not in WAS else {"class_": WAS[o]})) for o in order]
    return out + [node("p", 1, "a·4 a·9")] * extra


def moved(order: tuple[str, ...], town: str = "Aa·4 Aa·4, Aa·8") -> companion_fix.Fixing:
    found = {"jobs.card": 2, "jobs.cardTitle": 3, "jobs.cardCompany": 4, "jobs.cardLocation": 5}
    before = ("company", "town")
    pages = [
        sample("failed", job_cards(3, order, new=True, town=town), "a"),
        sample("failed", job_cards(4, order, new=True, town=town, extra=1), "b"),
        sample(
            "worked",
            job_cards(3, before, new=False, town=town),
            "w",
            found={k: [at + 4 * i for i in range(3)] for k, at in found.items()},
        ),
    ]
    return fixing_of("job_search", pages, list(found))


def nth(n: int) -> list[str]:
    return [f".job-card-container > p:nth-of-type({n})"]


@pytest.mark.parametrize(
    ("order", "key", "at", "why"),
    [
        (("town", "company"), "jobs.cardCompany", 1, "another line of each result"),
        (("town", "company"), "jobs.cardLocation", 2, "another line of each result"),
        (("badge", "company", "town"), "jobs.cardCompany", 1, "only LinkedIn's own words"),
        (("badge", "company", "town"), "jobs.cardCompany", 3, "another line of each result"),
    ],
)
def test_a_line_linkedin_moved_is_not_taken_for_the_one_that_stood_there(
    order: tuple[str, ...], key: str, at: int, why: str
) -> None:
    tried = moved(order).readings.score(key, nth(at), "ai")
    assert not tried.fits
    assert why in tried.why()


@pytest.mark.parametrize("wrong", [nth(1), [".job-card-container > a + p"]])
def test_a_place_in_a_list_is_never_sure_by_a_page_from_before_the_change(wrong: list[str]) -> None:
    """A town of one word looks as a company does: an owner looks first, whatever stood there before."""
    tried = moved(("town", "company"), town="Aa·9 Aa·9").readings.score("jobs.cardCompany", wrong, "ai")
    assert (tried.fits, tried.confidence) == (True, "medium")


# ---- searches with few results, other links beside them


def search(n: int, *, new: bool, others: int = 3, extra: int = 0) -> Nodes:
    """A job search as LinkedIn draws it: the results, and beside them the ad picked open with more jobs."""
    out = [node("main", 0), node("div", 1, class_="scaffold-layout__list"), node("ul", 2)]
    for _ in range(n):
        mark = {"data_testid": "job-row"} if new else {"class_": "jobs-search-results__list-item"}
        out.append(node("div" if new else "li", 3, **mark))
        out.append(node("a", 4, "Aa·7 Aa·7", href=JOB, class_="job-card-list__title"))
    out += [node("div", 1, class_="jobs-search__job-details--container"), node("a", 2, "Aa·7", href=JOB)]
    out += [node("h2", 2, "More jobs"), *[node("a", 2, "Aa·5 Aa·6", href=JOB)] * others]
    return out + [node("p", 1, "a·4 a·9")] * extra


def search_pages(first: int, second: int, *, new: bool) -> list[dict[str, Any]]:
    cards = [3 + 2 * i for i in range(6)]
    found = {"jobs.list": [1], "jobs.card": cards, "jobs.cardTitle": [at + 1 for at in cards]}
    return [
        sample("failed", search(first, new=new), "a"),
        sample("failed", search(second, new=new, extra=1), "b"),
        sample("worked", search(6, new=False), "w", found=found),
    ]


@pytest.mark.parametrize(("first", "second"), [(1, 2), (2, 8), (1, 8), (8, 9)])
@pytest.mark.parametrize("keys", [["jobs.list", "jobs.card"], ["jobs.card"]])
def test_the_ad_open_beside_a_short_search_is_no_result_left_out(
    first: int, second: int, keys: list[str]
) -> None:
    right = {"jobs.card": [{"selectors": ['[data-testid="job-row"]']}]}
    got, _ = fixed(search_pages(first, second, new=True), keys, right, {}, read="job_search")
    assert summary(got).keys() == {"jobs.card"}
    assert all(r.passed for r in got.proposals[0].results or [])
    nothing = fixing_of("job_search", search_pages(first, second, new=False), keys)
    assert nothing.gone == [], "nothing changed: the place is not broken"


def company_search(n: int, *, new: bool, others: int) -> Nodes:
    out = [node("main", 0), node("ul", 1, **({"data_testid": "company-results"} if new else {}))]
    for _ in range(n):
        out.append(node("li", 2, **({} if new else {"class_": "reusable-search__result-container"})))
        out += [node("a", 3, "{{company}} Aa·8", href=COMPANY), node("div", 3, "Aa·5 Aa·14")]
    out += [node("section", 1), node("h2", 2, "Pages people also viewed")] if others else []
    return out + [node("a", 2, "Aa·6", href=COMPANY)] * others


def test_companies_linkedin_suggests_below_a_search_are_no_results_and_one_left_out_still_is() -> None:
    pages = [
        sample("failed", company_search(2, new=True, others=3), "a"),
        sample("failed", company_search(1, new=True, others=3), "b"),
        sample("worked", company_search(2, new=False, others=3), "w", found={"company.card": [2, 5]}),
    ]
    fixing = fixing_of("company_search", pages, ["company.card"])
    assert fixing.readings.score("company.card", ['[data-testid="company-results"] > li'], "ai").fits
    pages[0]["nodes"] = company_search(4, new=True, others=3)
    fixing = fixing_of("company_search", pages, ["company.card"])
    first = fixing.readings.score("company.card", ['[data-testid="company-results"] > li:first-child'], "ai")
    assert not first.fits
    assert "more results than it found" in first.why()


# ---- short pages


def ad(paragraphs: int, *, new: bool, extra: int = 0) -> Nodes:
    box = {"data_testid": "job-ad-text"} if new else {"id": "job-details"}
    line = "Aa·4 the a·9 close for Aa·6 Aa·8 a·3 a·3 with a·5 a·6 a·4 a·9 a·8 and a·5."
    out = [
        node("main", 0),
        node("div", 1, class_="jobs-details"),
        node("h2", 2, "Aa·7 Aa·7", **({"id": "top"} if new else {})),
    ]
    out += [node("div", 2, **box), *[node("p", 3, line)] * paragraphs]
    return out + [node("p", 1, "a·4 a·9")] * extra


def ads(first: int, second: int) -> list[dict[str, Any]]:
    found = {"job.panel": [1], "job.description": [3]}
    return [
        sample("failed", ad(first, new=True), "a"),
        sample("failed", ad(second, new=True, extra=1), "b"),
        sample("worked", ad(20, new=False), "w", found=found),
    ]


@pytest.mark.parametrize(("first", "second"), [(3, 4), (3, 18), (18, 19)])
def test_a_short_job_ad_is_not_too_little_of_a_page(first: int, second: int) -> None:
    keys = ["job.panel", "job.description"]
    right = {"job.description": [{"selectors": ['[data-testid="job-ad-text"]']}]}
    got, _ = fixed(ads(first, second), keys, right, {}, read="job_ad")
    assert summary(got).keys() == {"job.description"}
    wrong = {"job.description": [{"selectors": ["#top"]}]}
    got, ai = fixed(ads(first, second), keys, wrong, wrong, read="job_ad")
    assert got.outcome == CompanionFixOutcome.no_safe_fix
    assert "far less than where the read worked" in ai.calls[1][1]


def test_a_search_with_one_result_beside_a_long_ad_is_still_its_list() -> None:
    """The ad beside it is longer than any where the read worked: the other search says it is the list."""

    def page(n: int, *, new: bool, words: int) -> Nodes:
        box = {"data_testid": "job-results"} if new else {"class_": "scaffold-layout__list"}
        out = [node("main", 0), node("div", 1, **box)]
        out += [node("a", 2, "Aa·7 Aa·7 Aa·9 Aa·9", href=JOB)] * n
        return out + [node("p", 1, " ".join(["a·4"] * 30))] * (words // 30)

    pages = [
        sample("failed", page(1, new=True, words=90), "a"),
        sample("failed", page(20, new=True, words=30), "b"),
        sample("worked", page(25, new=False, words=30), "w", found={"jobs.list": [1]}),
    ]
    right = {"jobs.list": [{"selectors": ['[data-testid="job-results"]']}]}
    got, _ = fixed(pages, ["jobs.list"], right, {}, read="job_search")
    assert "job-results" in json.dumps([[s.root for s in p.selectors or []] for p in got.proposals])


# ---- long names


def test_a_company_name_of_many_short_words_is_a_name_within_linkedins_own_limit() -> None:
    many = "Aa·6 Aa·6 for Aa·2, Aa·2 & Aa·3 | A Aa·3 for Aa·6 Aa·3 | By Aa·2 & Aa·2 | Aa·3. 0·4"
    for key in ("about.name", "company.heading", "company.cardName"):
        page = Page("a", "failed", [CompanionSampleNode.model_validate(node("h1", 0, many))])
        assert problem(key, page.els[0]) == "", key
        page = Page("b", "failed", [CompanionSampleNode.model_validate(node("h1", 0, "Aa·6 " * 17))])
        assert problem(key, page.els[0]) != "", "a paragraph is none"
