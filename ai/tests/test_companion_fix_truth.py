"""companion.suggest_fix: what is taken for right (1.264.0). Another company's name, a line of a result, one
result of several, a small part of a panel or the wrong link never passes for what the place finds; what the
read never came to look for, inside something gone, is fixed too (made-up pages, fake AI)."""

from __future__ import annotations

import json
from typing import Any

import pytest
from bs4 import BeautifulSoup

from hiringplug_ai.contracts import CompanionFixOutcome, CompanionFixSuggestedJob, CompanionSuggestFixJob
from hiringplug_ai.jobs import companion_fix, companion_fix_kinds
from hiringplug_ai.jobs import companion_fix_recipe as recipe
from hiringplug_ai.jobs import companion_fix_table as table
from hiringplug_ai.jobs.companion_fix_page import Page

from .test_companion_fix import FIX, node
from .test_companion_fix_pages import fixed, sample, summary

COMPANY = "https://www.linkedin.com/company/*"
PERSON = "https://www.linkedin.com/in/*"
Nodes = list[dict[str, Any]]


def new_ones(got: CompanionFixSuggestedJob, key: str) -> list[Any]:
    """What a fix finds the place with: its recipes, or the selectors that were not the companion's."""
    fix = next(p for p in got.proposals if p.key == key)
    if fix.recipes:
        return [companion_fix.plain(r) for r in fix.recipes]
    return [s.root for s in fix.selectors or [] if s.root not in table.FIND[key]]


# ---- another company's name


def about(*, above: bool, extra: int = 0) -> Nodes:
    """An About page whose top card says the company asked for; above: another's name now stands first."""
    other = [node("div", 1, class_="k3v9x1"), node("h2", 2, "Aa·9 Aa·9")] if above else []
    card = "org.headerCard.000000" if above else "pages.topCard.000000"
    return [
        node("main", 0, id="workspace"),
        *other,
        node("section", 1, aria_label="Primary content"),
        node("div", 2, componentkey=card),
        node("h2", 3, "{{company}} Aa·3 Aa·3"),
        node("p", 3, "Aa·5 Aa·14"),
        *[node("p", 1, "a·4 a·9")] * extra,
    ]


FIRST_JOB = {"fixId": FIX, "read": "company_about", "nodes": about(above=True), "places": []}


@pytest.mark.parametrize("kind", ["failed", "rescued"])
def test_a_page_that_gave_another_companys_name_never_teaches_it(kind: str) -> None:
    """What the generic way found there (a company beside this one) is not what the place finds."""
    pages = [
        sample(kind, about(above=True), "a", found={"about.name": [2]}),
        sample(kind, about(above=True, extra=1), "b", found={"about.name": [2]}),
        sample("worked", about(above=False), "c", found={"about.name": [3]}),
        sample("worked", about(above=False, extra=2), "d", found={"about.name": [3]}),
    ]
    got, ai = fixed(pages, ["about.name"], use_ai=False)
    assert ai.calls == [], "the pages it worked on say the company asked for, and this one says it too"
    page = Page(id="a", kind="failed", nodes=CompanionSuggestFixJob.model_validate(FIRST_JOB).nodes)
    found = [recipe.run(page, r, page.soup)[:1] for r in new_ones(got, "about.name")]
    assert found
    assert all("{{company}}" in el.text for els in found for el in els)


# ---- facts LinkedIn reads out in an aria-label


def test_facts_moved_into_labels_are_read_from_them_without_the_ai() -> None:
    names = ["Industry", "Company size", "Headquarters"]
    said = ["Aa·5 Aa·14", "0#0·6 employees", "Aa·4 Aa·4, Aa·8"]

    def drawn(new: bool, extra: int) -> Nodes:
        rows: Nodes = []
        for name, value in zip(names, said, strict=True):
            if new:
                rows += [node("div", 1, aria_label=name, role="group"), node("svg", 2), node("p", 2, value)]
            else:
                rows += [node("dt", 1, name), node("dd", 1, value)]
        return [node("main", 0), *rows, *[node("p", 1, "a·4 a·9")] * extra]

    old, now = [1, 2, 3, 4, 5, 6], [1, 3, 4, 6, 7, 9]
    got, ai = fixed(
        [
            sample("rescued", drawn(True, 0), "a", found={"about.facts": now}),
            sample("rescued", drawn(True, 1), "b", found={"about.facts": now}),
            sample("worked", drawn(False, 2), "c", found={"about.facts": old}),
        ],
        ["about.facts"],
        use_ai=False,
    )
    assert ai.calls == []
    assert summary(got).keys() == {"about.facts"}
    assert '"label"' in json.dumps(new_ones(got, "about.facts"))


# ---- places inside something that is gone


def job_ad(new: bool, extra: int = 0) -> Nodes:
    panel, title = (
        ("jobs-panel_x7", "topcard-title_x7") if new else ("jobs-details", "top-card-layout__title")
    )
    side = [node("aside", 1, class_="more_x7"), node("div", 2, "Aa·7 Aa·4", class_="topcard-title_side")]
    return [
        node("main", 0),
        node("div", 1, class_=panel),
        node("div", 2, "Aa·7 Aa·7", class_=title),
        node("p", 2, "About the job"),
        node("p", 2, "Aa·4 the a·9 close for Aa·6 Aa·8 Aa·3 Aa·3 with a·5 a·6 a·4 a·9 a·8 and a·5."),
        *(side if new else []),
        *[node("p", 1, "a·4 a·9")] * extra,
    ]


def job_pages() -> list[dict[str, Any]]:
    """The read stops at the panel it cannot find, so it never looked for the title."""
    return [
        sample("failed", job_ad(True), "a", keys=["job.panel"]),
        sample("failed", job_ad(True, 1), "b", keys=["job.panel"]),
        sample(
            "worked",
            job_ad(False),
            "c",
            keys=["job.panel", "job.title"],
            found={"job.panel": [1], "job.title": [2]},
        ),
    ]


def test_what_is_inside_a_gone_panel_is_fixed_with_it() -> None:
    reply = {
        "job.panel": [{"selectors": [".jobs-panel_x7"]}],
        "job.title": [{"selectors": [".topcard-title_x7"]}],
    }
    got, _ = fixed(job_pages(), ["job.title", "job.panel"], reply, {}, read="job_ad")
    assert new_ones(got, "job.panel") == [".jobs-panel_x7"]
    assert new_ones(got, "job.title") == [".topcard-title_x7"], "the next read would have failed on it"


def test_a_small_part_of_the_page_and_a_title_outside_the_panel_are_refused() -> None:
    reply = {
        "job.panel": [{"selectors": [".more_x7"]}],
        "job.title": [{"selectors": [".topcard-title_side"]}],
    }
    got, _ = fixed(job_pages(), ["job.title", "job.panel"], reply, reply, read="job_ad")
    assert got.outcome == CompanionFixOutcome.no_safe_fix
    reply["job.panel"] = [{"selectors": [".jobs-panel_x7"]}]
    got, _ = fixed(job_pages(), ["job.title", "job.panel"], reply, reply, read="job_ad")
    assert [p.key for p in got.proposals] == ["job.panel"], "another job's title, beside the panel"


# ---- results


def companies(new: bool, n: int, *, nested: bool = False) -> Nodes:
    """Company search results: before, each a marked one (nested: two marks, one inside the other, as in
    LinkedIn's older markup); now plain list items, beside a side column with one company."""
    out = [node("main", 0), node("ul", 1, data_testid="company-results")]
    for _ in range(n):
        out.append(node("li", 2, **({} if new else {"class_": "reusable-search__result-container"})))
        out.append(node("div", 3, **({} if new or not nested else {"class_": "entity-result"})))
        out += [node("a", 4, "{{company}} Aa·8", href=COMPANY), node("div", 3, "Aa·5 Aa·14")]
    side = [node("aside", 0, class_="rail"), node("ul", 1), node("li", 2), node("a", 3, "Aa·6", href=COMPANY)]
    return out + (side if new else [])


def company_pages(*, nested: bool = False) -> list[dict[str, Any]]:
    marks = (0, 1) if nested else (0,)
    return [
        sample("failed", companies(True, 3), "a"),
        sample("failed", companies(True, 4), "b"),
        *(
            sample(
                "worked",
                companies(False, n, nested=nested),
                f"w{n}",
                found={"company.card": [2 + 4 * i + m for i in range(n) for m in marks]},
            )
            for n in (2, 3)
        ),
    ]


def test_results_read_in_older_markup_twice_marked_do_not_refuse_the_right_ones() -> None:
    right = [{"selectors": ['[data-testid="company-results"] > li']}]
    got, _ = fixed(
        company_pages(nested=True), ["company.card"], {"company.card": right}, {}, read="company_search"
    )
    assert summary(got).keys() == {"company.card"}
    assert all(r.passed for r in got.proposals[0].results or [])


@pytest.mark.parametrize(
    ("wrong", "why"),
    [
        (".rail li", "the page has more results than it found"),
        ("li:not([class]) > div + div", "a part of each result"),
    ],
)
def test_one_result_of_several_or_a_line_of_each_is_no_result(wrong: str, why: str) -> None:
    pages = company_pages()
    pages[0]["primary"] = True
    fixing = companion_fix.Fixing(
        CompanionSuggestFixJob.model_validate(
            {
                "fixId": FIX,
                "read": "company_search",
                "nodes": pages[0]["nodes"],
                "samples": pages,
                "places": [{"key": "company.card", "selectors": table.FIND["company.card"]}],
            }
        )
    )
    tried = fixing.readings.score("company.card", [wrong], "ai")
    assert not tried.fits
    assert why in tried.why()


def people(new: bool, n: int) -> Nodes:
    """A people search; now the first result's box holds all of them, each a list item deeper in."""
    deep = 1 if new else 0
    out = [node("main", 0), node("div", 1, role="list")]
    if new:
        out.append(node("div", 2, componentkey="SearchResults_all"))
    for i in range(n):
        mark = {"componentkey": "SearchResults_card"} if i == 0 else {}
        out += [node("div", 2 + deep, **mark), node("div", 3 + deep, role="listitem")]
        out += [node("a", 4 + deep, href=PERSON), node("p", 5 + deep, "Aa·3 Aa·7")]
    return out


def test_one_card_found_where_the_page_shows_more_is_a_broken_place() -> None:
    """The first card is still found, so the place says nothing is missing: the links say who was left out."""
    key = "hr.card"
    pages = [
        sample("failed", people(True, 4), "a", found={key: [4]}),
        sample("failed", people(True, 3), "b", found={key: [4]}),
        sample("worked", people(False, 5), "c", found={key: [3 + 4 * i for i in range(5)]}),
    ]
    for page in pages[:2]:  # only the first result keeps the mark the place goes by
        page["nodes"][1]["attrs"], page["nodes"][2]["attrs"] = {}, {}
    got, _ = fixed(pages, [key], use_ai=False, read="people_search")
    assert summary(got).keys() == {key}
    assert (got.proposals[0].foundBefore, got.proposals[0].foundAfter) == (1, 4)


# ---- links


def test_what_only_stands_inside_a_link_is_not_the_link() -> None:
    person = "hr.person.link"

    def card(new: bool, n: int) -> Nodes:
        out = [node("main", 0), node("div", 1, role="list")]
        for _ in range(n):
            out += [node("div", 2), node("div", 3, role="listitem"), node("a", 4, href=PERSON)]
            out += [node("div" if new else "p", 5, "Aa·3 Aa·7"), node("span", 5, "Aa·6")]
        return out

    def page(kind: str, new: bool, n: int, ident: str) -> dict[str, Any]:
        cards = [3 + 5 * i for i in range(n)]
        found = {"hr.card": cards, **({} if new else {person: [4 + 5 * i for i in range(n)]})}
        return sample(kind, card(new, n), ident, found=found)

    def ask(css: str) -> CompanionFixSuggestedJob:
        steps = {"recipe": {"v": 1, "from": "scope", "steps": [{"find": css}, {"nth": 0}]}}
        got, _ = fixed(
            [page("failed", True, 3, "a"), page("failed", True, 4, "b"), page("worked", False, 3, "c")],
            ["hr.card", person],
            {person: [steps]},
            {person: [steps]},
            read="people_search",
        )
        return got

    for wrong in ("a > div", "span"):
        used = [new_ones(got, p.key) for got in [ask(wrong)] for p in got.proposals]
        assert wrong not in json.dumps(used)


def test_an_employers_link_is_not_the_jobs() -> None:
    """A result's title links to the job; the employer's line, on one line too, links to the company."""

    def ads(new: bool, n: int) -> Nodes:
        title, firm = ("job-link_a81", "firm_a81") if new else ("job-card-list__title", "firm")
        out = [node("main", 0), node("ul", 1, class_="scaffold-layout__list")]
        for _ in range(n):
            out += [node("li", 2, class_="job-card-container")]
            out += [node("a", 3, "Aa·7 Aa·7", class_=title, href="/jobs/*")]
            out += [node("a", 3, "Aa·6 Aa·8", class_=firm, href=COMPANY)]
        return out

    pages = [
        sample("failed", ads(True, 3), "a"),
        sample("failed", ads(True, 4), "b"),
        sample("worked", ads(False, 3), "c", found={"jobs.cardTitle": [3, 6, 9]}),
    ]
    keys = ["jobs.card", "jobs.cardTitle"]
    assert companion_fix_kinds.PARENTS["jobs.cardTitle"][0] == "jobs.card"
    wrong = {"jobs.cardTitle": [{"selectors": [".firm_a81"]}]}
    got, ai = fixed(pages, keys, wrong, wrong, read="job_search")
    assert ".firm_a81" not in json.dumps([[s.root for s in p.selectors or []] for p in got.proposals])
    assert "the link to something else" in ai.calls[1][1]


def test_a_list_item_of_words_alone_is_a_line_and_one_holding_a_card_is_not() -> None:
    soup = BeautifulSoup(
        "<ul><li>Shah Alam, Selangor</li><li><div>Shah Alam, Selangor</div></li></ul>", "lxml"
    )
    town, card = soup.find_all("li")
    assert companion_fix_kinds.a_line(town)
    assert not companion_fix_kinds.a_line(card)


def job_cards(new: bool, n: int) -> Nodes:
    """A jobs search: each result a title, its company (a link) and its town (a plain list item)."""
    was = (
        "job-card-list__title--link",
        "artdeco-entity-lockup__subtitle",
        "job-card-container__metadata-item",
    )
    title, company, town = ("job-link_a81", "employer-line", "place-line") if new else was
    out = [node("main", 0), node("ul", 1, class_="results-pane" if new else "jobs-search-results-list")]
    for i in range(n):
        out.append(node("li", 2, **({} if new else {"class_": "jobs-search-results__list-item"})))
        out.append(node("div", 3, class_="job-row" if new else "job-card-container"))
        out.append(node("a", 4, "Aa·7 Aa·7", href="https://www.linkedin.com/jobs/view/*", class_=title))
        out += [node("div", 4, class_=company), node("a", 5, f"Aa·{8 + i % 2} Aa·9", href=COMPANY)]
        out += [node("ul", 4), node("li", 5, "Aa·4 Aa·4, Aa·8", class_=town)]
    return out


def job_search(key: str, tried: str) -> Any:
    lines = {"jobs.cardTitle": 4, "jobs.cardCompany": 5, "jobs.cardLocation": 8}
    pages = [
        sample("failed", job_cards(True, 3), "a", primary=True),
        sample("failed", job_cards(True, 4), "b"),
        *(
            sample(
                "worked",
                job_cards(False, n),
                f"w{n}",
                found={k: [at + 7 * i for i in range(n)] for k, at in lines.items()},
            )
            for n in (2, 3)
        ),
    ]
    places = [{"key": k, "selectors": table.FIND[k]} for k in ("jobs.card", *lines)]
    fixing = companion_fix.Fixing(
        CompanionSuggestFixJob.model_validate(
            {
                "fixId": FIX,
                "read": "job_search",
                "nodes": pages[0]["nodes"],
                "samples": pages,
                "places": places,
            }
        )
    )
    return fixing.readings.score(key, [tried], "ai")


@pytest.mark.parametrize(
    ("key", "right", "wrong"),
    [
        ("jobs.cardLocation", ".place-line", ".employer-line"),
        ("jobs.cardCompany", ".employer-line", ".place-line"),
    ],
)
def test_a_results_town_is_not_its_company_nor_its_company_its_town(key: str, right: str, wrong: str) -> None:
    assert job_search(key, right).fits
    tried = job_search(key, wrong)
    assert not tried.fits
    assert "another line of each result" in tried.why()
