"""What tells the right thing on a page from another beside it, when both are the right kind (1.264.0): how a
line of a result looks (LinkedIn's words and marks in it, the comma of a town), whether a value goes by a
place in a list alone ("the first paragraph"), and how much of the page's own column stands outside a part of
it. Used where a candidate is scored (companion_fix_score)."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable, Sequence
from typing import Any

import soupsieve
from bs4 import Tag

from . import companion_fix_recipe as recipe
from . import companion_fix_table as table
from .companion_fix_expect import ASIDE, Value
from .companion_fix_page import Page, text_of

FEW = 3  # lines read, at least, before they say how such a line looks
MOSTLY, HARDLY = 0.8, 0.2  # of the lines read
HALF = 0.5  # of the lines found now
NAMES = "names something"  # a word that is not LinkedIn's
_POSITION = re.compile(r":(?:nth|first|last|only)-[\w-]+(?:\([^()]*\))?")
_NEXT = re.compile(r"(\[[^\]]*\])|\+")
_ANCHORS = frozenset({"text", "textStarts", "label"})


def looks(el: Tag) -> frozenset[str]:
    """How a line looks in a sample: the marks in it (a comma...), LinkedIn's words, and whether it names
    something beside them."""
    text = text_of(el)
    plain = table.ASKED.sub("", table.SHAPE.sub("", text))
    said = {w for w in plain.lower().split() if w in table.WORDS}
    names = {NAMES} if any(not table.linkedins(w) for w in text.split()) else set[str]()
    return frozenset({c for c in plain if not c.isalnum() and not c.isspace()} | said | names)


def share(looked: Sequence[frozenset[str]], mark: str) -> float:
    """In how many of the lines a mark is."""
    return sum(mark in one for one in looked) / max(1, len(looked))


def only_linkedins(mine: Sequence[frozenset[str]], found: Sequence[frozenset[str]]) -> bool:
    """Whether what is found says LinkedIn's words only ("Easy Apply") where the place named something."""
    return len(mine) >= FEW and share(mine, NAMES) >= MOSTLY and share(found, NAMES) <= HALF


def another_place(
    mine: Sequence[frozenset[str]],
    theirs: Sequence[frozenset[str]],
    found: Sequence[frozenset[str]],
    beside: Sequence[frozenset[str]],
) -> bool:
    """Whether the lines found look as another place's of the results did, not as the place's own: with a
    mark only the other's had, or without one only its own had, which other lines of those results have
    (beside)."""
    if min(len(mine), len(theirs)) < FEW:
        return False
    for mark in set[str]().union(*mine, *theirs):
        own, other, now = share(mine, mark), share(theirs, mark), share(found, mark)
        if other >= MOSTLY and own <= HARDLY and now >= HALF:
            return True
        if own >= MOSTLY and other <= HARDLY and now <= HARDLY and share(beside, mark) >= HALF:
            return True
    return False


def lines_beside(el: Tag, card: Tag) -> frozenset[str]:
    """How the other lines of a result look, all together."""
    out = set[str]()
    for d in card.find_all(True):
        own = any(isinstance(c, str) and c.strip() for c in d.children)
        if own and d is not el and el not in d.parents and d not in el.parents:
            out |= looks(d)
    return frozenset(out)


def _any_place(selector: str) -> str:
    """The selector without saying which one of several: any such child, any sibling after."""
    loose = _POSITION.sub(":not(html)", selector)
    return _NEXT.sub(lambda m: m.group(1) or "~", loose)


def _recipe_by_position(
    page: Page, r: recipe.Recipe, right: Callable[[Tag], bool], roots: Sequence[Any]
) -> bool:
    steps = r["steps"]
    for i, step in enumerate(steps):
        if {"next", "prev"} & set(step) and not any(_ANCHORS & set(s) for s in steps[:i]):
            return True
    loose = [
        {op: _any_place(v) if op in recipe.SELECTOR_OPS else v for op, v in step.items()}
        for step in steps
        if "nth" not in step
    ]
    if not loose:
        return False
    return any(sum(map(right, recipe.run(page, {**r, "steps": loose}, root))) > 1 for root in roots)


def by_position(page: Page, value: Value, right: Callable[[Tag], bool], cards: Sequence[Tag] | None) -> bool:
    """Whether a value finds what it does by its place in a list alone: without it, more things as right are
    found there. What stood first before LinkedIn's change need not now."""
    if value.get("recipes"):
        roots: Sequence[Any] = cards if cards is not None else (None,)
        return any(_recipe_by_position(page, r, right, roots) for r in value["recipes"] if "value" not in r)
    now, loose = (page.select(s) or [] for s in (value["selectors"], [*map(_any_place, value["selectors"])]))
    return sum(map(right, loose)) > sum(map(right, now))


def words_outside(page: Page, parts: Iterable[Tag]) -> int:
    """How many words the page's own column (never its side column or menu) holds outside these parts."""
    held = {id(p) for p in parts}
    main = page.soup.select_one("main") or page.soup
    return sum(
        len(str(said).split())
        for said in main.find_all(string=True)
        if said.parent is not None
        and not held & {id(p) for p in said.parents}
        and soupsieve.closest(ASIDE, said.parent) is None
    )
