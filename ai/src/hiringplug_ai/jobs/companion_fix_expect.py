"""Whether what a place's value finds on a page sample is right (1.264.0): each element its kind of thing
(companion_fix_kinds) and what the place expects of it (the table's expect: words, a link, named, never the
side column), and all of them together. The same rules the companion checks as it reads (findcheck.js), so a
fix that passes here is one it takes; each says in plain words what was wrong.

read_value tries one value (selectors or recipes) on a page the way the companion does: a place in a result
card is looked for card by card, one of a kind is the first found, labels give their values.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from itertools import pairwise
from typing import Any

import soupsieve
from bs4 import Tag

from . import companion_fix_kinds as kinds
from . import companion_fix_recipe as recipe
from . import companion_fix_table as table
from .companion_fix_page import Page, norm, text_of

Value = dict[str, list[Any]]  # {"selectors": [...]} or {"recipes": [...]}

ASIDE = 'aside, nav, header, [role="complementary"], [role="navigation"]'
# A role's dates as LinkedIn shows them ("Sep 2025 - Present · 3 mos").
DATE_RANGE = re.compile(
    "((?:[A-Za-z]+ )?(?:19|20)[0-9]{2})\\s*[-\u2013\u2014]\\s*"
    "(Present|(?:[A-Za-z]+ )?(?:19|20)[0-9]{2})(?:\\s*·.*)?",
    re.IGNORECASE,
)

NOTHING = "it found nothing"
TOO_MANY = "it found too much of the page"
ELSE = "it found something else than was read where the read worked"
WRONG_KIND = {
    "name": "it found the block around the name, not just the name",
    "line": "it found the block around the line, not just the line",
    "card": "it found the whole list, not each result",
    "control": "it found something that is no button or link",
    "field": "it found something that is no box to type in",
}
WRONG_TOGETHER = {
    "card": "it found results inside one another",
    "region": "it found too many parts of the page, or one inside another",
}
OTHER_COMPANY = "it found another company's facts, beside this one's"
OUTSIDE_CARDS = "it found something outside the results, or two in one result"
LINK_WORDS = {"in": "it found no link to a profile", "company": "it found no link to a company page"}

# Of ten results one may be odd (a member who hides their name): most of them wrong, least of them read.
MOST_WRONG = 0.2
LEAST_READ = 0.6


def problem(key: str, el: Tag, old: Sequence[str] = ()) -> str:
    """What is wrong with one element found for the place, in plain words ("": nothing). old: the place's
    selectors in use (for the kind of link they find, when the table has none of its own)."""
    if not kinds.element_fits(key, el):
        return WRONG_KIND.get(kinds.kind_of(key), "it found the wrong kind of thing")
    if not kinds.same_link(key, el, old):
        return "it found something that is not the link the read needs"
    expect = table.place(key).get("expect")
    return _expected(expect, el) if expect else ""


def _expected(expect: dict[str, Any], el: Tag) -> str:
    text, plain = text_of(el), norm(el)
    low, high = expect.get("words", (0, 10**6))
    least, most = expect.get("chars", (0, 10**6))
    link, starts = expect.get("link", ""), expect.get("starts")
    checks = (
        (low <= len(text.split()) <= high, "it found too many or too few words"),
        (least <= kinds.chars(el) <= most, "it found more words than a name has"),
        (not expect.get("line") or kinds.a_line(el), WRONG_KIND["line"]),
        (not expect.get("named") or recipe.named(text), "it found only LinkedIn's own words, not a name"),
        (plain not in expect.get("not", ()), "it found LinkedIn's own words, not what the page is about"),
        (
            not link or (recipe.links_to(el, link) and (not expect.get("itself") or el.name == "a")),
            LINK_WORDS.get(link, "it found no link to a job"),
        ),
        (not expect.get("date") or DATE_RANGE.fullmatch(text), "it found no dates"),
        (
            starts is None or any(recipe.starts(plain, p) for p in starts),
            "it found other words than LinkedIn's label",
        ),
        (
            expect.get("aside") is not False or soupsieve.closest(ASIDE, el) is None,
            "it found the page's side column or menu",
        ),
    )
    return next((why for good, why in checks if not good), "")


def _whole(key: str, count: int) -> str:
    """What is wrong with how many a place found ("": nothing)."""
    place = table.place(key)
    low, high = place.get("expect", {}).get("count", (0, 10**6))
    if not low <= count <= high or count > place.get("most", 10**6):
        return TOO_MANY if count > low else "it found too few"
    return ""


@dataclass
class Read:
    """What a value finds on a page: els (a pairs place's label, value, label...), and what is wrong ("")."""

    els: list[Tag] = field(default_factory=list)
    count: int = 0
    wrong: str = NOTHING

    @property
    def right(self) -> bool:
        return not self.wrong

    @property
    def nothing(self) -> bool:
        return self.wrong == NOTHING


def _all_right(key: str, els: list[Tag], nodes: int, cards: Sequence[Tag], old: Sequence[str]) -> Read:
    """The elements a selector (or several together) finds, checked: every one, and all of them together."""
    if not els:
        return Read()
    wrong = TOO_MANY if len(els) > max(10, min(200, nodes // 3)) else ""
    wrong = wrong or next((why for el in els if (why := problem(key, el, old))), "") or _whole(key, len(els))
    if not wrong and not kinds.together(key, els, cards):
        wrong = WRONG_TOGETHER.get(kinds.kind_of(key), OUTSIDE_CARDS)
    return Read(els, len(els), wrong)


def by_selectors(
    page: Page, key: str, selectors: Sequence[str], cards: Sequence[Tag] = (), old: Sequence[str] = ()
) -> Read:
    """All that the selectors find: one of a kind, the first selector's that finds it right; else together."""
    if table.place(key).get("mode") == "first" and len(selectors) > 1:
        reads = [by_selectors(page, key, [s], cards, old) for s in selectors]
        return next((r for r in reads if r.right), next((r for r in reads if not r.nothing), Read()))
    els = page.select(selectors)
    if els is None:
        return Read(wrong="a selector no browser reads")
    if page.kind == "worked":
        els = outermost(key, els)  # its older markup may nest them, and was read right
    return _all_right(key, els, len(page.nodes), cards, old)


def _first_right(page: Page, key: str, recipes: Iterable[dict[str, Any]], scope: Tag) -> Read:
    wrong = Read()
    for r in recipes:
        els = recipe.run(page, r, scope)[:1]
        if els and not (why := problem(key, els[0])):
            return Read(els, 1, "")
        if els and wrong.nothing:
            wrong = Read(els, 1, why)
    return wrong


def _shared(a: Tag, b: Tag) -> int:
    """How deep the smallest part of the page holding both is."""
    around = {id(p) for p in (b, *b.parents)}
    part = next((p for p in (a, *a.parents) if id(p) in around), None)
    return len(list(part.parents)) if part is not None else 0


def _home(page: Page) -> Tag | None:
    """The first part of the page's own column that names the company the read asked for."""
    main = page.soup.select_one("main") or page.soup
    names = [s.parent for s in main.find_all(string=table.ASKED) if s.parent is not None]
    return next((el for el in names if soupsieve.closest(ASIDE, el) is None and not recipe.hidden(el)), None)


def _others(page: Page, home: Tag, els: Sequence[Tag], known: Iterable[str]) -> bool:
    """Whether a label found is another company's: the same one stands nearer to the company asked for."""
    drawn = [
        el
        for el in page.soup.find_all(True)
        if (el.string or el.has_attr("aria-label"))
        and recipe.label_of(el, known) in known
        and soupsieve.closest(ASIDE, el) is None
        and not recipe.hidden(el)
    ]
    return any(
        recipe.label_of(other, known) == recipe.label_of(el, known)
        and _shared(home, other) > _shared(home, el)
        for el in els
        for other in drawn
    )


def _pairs(page: Page, key: str, recipes: Iterable[dict[str, Any]], scope: Tag) -> Read:
    labels = table.place(key).get("expect", {}).get("labels", {})
    known, els, wrong = set[str](), list[Tag](), ""
    home = _home(page)
    for r in recipes:
        # Of a label shown twice, the one nearer to the company asked for, as the companion reads it.
        found = recipe.run(page, r, scope)
        for label in sorted(found, key=lambda el: -_shared(home, el)) if home is not None else found:
            name = recipe.label_of(label, labels.get("set", ()))
            if name in known or (labels and name not in labels["set"]):
                continue
            value = recipe.value(page, r, label, scope)
            why = problem(key, value) if value is not None else "it found a label without its value"
            if value is not None and not why:
                known.add(name)
                els += [label, value]
            wrong = wrong or why
    if len(known) >= max(1, labels.get("min", 1)):
        if home is not None and _others(page, home, els[::2], labels.get("set", ())):
            return Read(els, len(known), OTHER_COMPANY)
        return Read(els, len(known), _whole(key, len(known)))
    return Read(els, len(known), wrong or NOTHING)


def by_recipes(
    page: Page, key: str, recipes: Sequence[dict[str, Any]], cards: Sequence[Tag] | None = None
) -> Read:
    """What the recipes find; cards: the results a place inside each is looked for in (None: the page)."""
    if cards is None:
        if table.place(key).get("mode") == "pairs":
            return _pairs(page, key, recipes, page.soup)
        return _first_right(page, key, recipes, page.soup)
    reads = [_first_right(page, key, recipes, card) for card in cards]
    right = [r for r in reads if r.right]
    wrong = [r for r in reads if not r.right and not r.nothing]
    if wrong and (len(cards) < 5 or len(wrong) > MOST_WRONG * len(cards)):
        return Read([r.els[0] for r in wrong], len(wrong), wrong[0].wrong)
    if len(right) < max(1, LEAST_READ * len(cards)):
        return Read(wrong=NOTHING if not right else "it found it in too few of the results")
    return Read([r.els[0] for r in right], len(right), "")


def read_value(
    page: Page, key: str, value: Value, cards: Sequence[Tag] | None = None, old: Sequence[str] = ()
) -> Read:
    """What a place's value finds on the page, and whether it is right."""
    if value.get("recipes"):
        return by_recipes(page, key, value["recipes"], cards)
    return by_selectors(page, key, value.get("selectors", ()), cards or (), old)


def manner(el: Tag) -> set[str]:
    """How an element's words look in a sample: what was asked for ("{{company}}"), LinkedIn's words, and the
    shapes of the others without their length ("Aa")."""
    return {w.split("·")[0] if table.SHAPE.search(w) else w for w in text_of(el).split()}


def asked(els: Iterable[Tag]) -> set[str]:
    """What the read asked for that every one of these says ({{company}})."""
    said = [set(table.ASKED.findall(text_of(el))) for el in els]
    return set.intersection(*said) if said else set()


def names_another(els: Sequence[Tag], want: set[str], page: Page) -> bool:
    """Whether what was found is not what the read asked for (want), though the page says that elsewhere."""
    return bool(want and els) and not want <= asked(els[:1]) and want <= asked([page.soup])


def says_the_same(el: Tag, read: Sequence[Tag]) -> bool:
    """Whether it says what these said: the company asked for, and nothing they never held (the first words of
    a text about the company are written otherwise than its name)."""
    want = asked(read)
    return bool(want) and want <= manner(el) and manner(el) <= set[str]().union(*map(manner, read))


def _same(a: Tag, b: Tag) -> bool:
    """One element, or one around the other holding nothing more (a name's heading, and the span in it)."""
    if a is b:
        return True
    related = any(p is b for p in a.parents) or any(p is a for p in b.parents)
    return related and norm(a) == norm(b)


def outermost(key: str, els: Sequence[Tag]) -> list[Tag]:
    """Results or parts drawn one inside the other (a list item and the box it holds): the outer ones, as the
    readers take them. One holding two that stand side by side is the list of them: left as found."""
    if kinds.kind_of(key) not in ("card", "region"):
        return list(els)
    ids = {id(el) for el in els}
    outer = [el for el in els if not any(id(p) in ids for p in el.parents)]
    for box in outer:
        inside = [el for el in els if any(p is box for p in el.parents)]
        if any(not any(p is a for p in b.parents) for a, b in pairwise(inside)):
            return list(els)
    return outer


def agrees(key: str, found: Sequence[Tag], truth: Sequence[Tag]) -> bool:
    """Whether it found what was read on that page: nothing else, and most of it."""
    if not found:
        return False
    truth = outermost(key, truth)
    if table.place(key).get("mode") == "first" and key not in kinds.PARENTS:
        return any(_same(found[0], t) for t in truth)
    if len(truth) < 40 and not all(any(_same(el, t) for t in truth) for el in found):
        return False  # a sample says at most 40 elements of a place
    return sum(any(_same(el, t) for el in found) for t in truth) >= LEAST_READ * len(truth)
