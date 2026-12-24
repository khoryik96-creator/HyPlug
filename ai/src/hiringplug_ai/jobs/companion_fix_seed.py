"""Candidates made without the AI (1.264.0). Which element a place's thing is:

- on a page a generic recipe rescued, or one the read worked on: the one its sample says was read;
- on a page the read failed on: the one that says what was read on those others (the company the read asked
  for, LinkedIn's own words), or for facts read by their labels, each label and the first words after it.

That element's own lasting marks say how to find it again: LinkedIn's component name, test id or view name,
its role and label, the nearest part of the page with such a mark, or LinkedIn's own words beside it. Each is
only a candidate, tried on every page like the AI's (companion_fix_score); nothing of a person, nor of what a
sample masks, is ever in one.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable, Iterator, Sequence
from itertools import islice, pairwise
from typing import Any

import soupsieve
from bs4 import Tag
from bs4.element import NavigableString

from . import companion_fix_recipe as recipe
from . import companion_fix_table as table
from .companion_fix_expect import ASIDE, says_the_same
from .companion_fix_page import Page, norm, readable, real
from .companion_fix_scored import generated

MOST = 24  # candidates tried for a place (the best few are kept by their score)
MOST_ALIKE = 14  # of them, made from the pages the read failed on
FROM_EACH = 3  # elements looked at on a page
NAMED = ("data-testid", "data-view-name", "data-test-id", "data-section", "id", "name")
MIN_PREFIX = 6
VISIBLE = {"keep": "visible"}
TEXT_TAGS = "h1, h2, h3, h4, dt, p, span"

Candidate = list[Any]  # selectors, or recipes


def _quoted(name: str, value: str, op: str = "=") -> str:
    return f'[{name}{op}"{value}"]' if value and '"' not in value and len(value) <= 120 else ""


def marks(el: Tag) -> list[str]:
    """Selectors for the element by its own lasting marks, the surest first."""
    out: list[str] = [_quoted(name, str(el.get(name) or "")) for name in NAMED]
    out += [_quoted(name, str(value)) for name, value in el.attrs.items() if name.startswith("data-test-")]
    component = str(el.get("componentkey") or "")
    prefix = re.split(r"~|0{4}|\d+$", component)[0]
    if prefix == component:
        out.append(_quoted("componentkey", component))
    if len(prefix) >= MIN_PREFIX:
        out.append(_quoted("componentkey", prefix, "^="))
    role, label = str(el.get("role") or ""), str(el.get("aria-label") or "")
    if label and all(table.linkedins(w) for w in label.split()):
        out.append((_quoted("role", role) if role else el.name) + _quoted("aria-label", label))
    elif role and role not in ("presentation", "none"):
        out.append(_quoted("role", role))
    out += [f"{el.name}.{c}" for c in el.get("class") or () if "-" in c and not generated(f".{c}")]
    return [s for s in dict.fromkeys(out) if s and readable(s) and real(s)]


def _around(el: Tag, top: Tag | None) -> Iterator[Tag]:
    """The elements around it, nearest first, up to top (6 at most)."""
    for i, parent in enumerate(el.parents):
        if i >= 6 or parent is top or parent.name in ("body", "[document]"):
            return
        yield parent


def _by_marks(el: Tag, top: Tag | None) -> Iterator[str]:
    """The element by its own marks, then by the nearest marked part around it."""
    yield from marks(el)
    if el.name in ("h1", "time", "dt", "dd"):
        yield el.name
    for parent in _around(el, top):
        for mark in marks(parent)[:2]:
            yield f"{mark} {el.name}"
            yield f"{mark} > {el.name}"
            for own in marks(el)[:1]:
                yield f"{mark} {own}"


def _order(el: Tag, root: Tag, find: str) -> int:
    shown = [d for d in root.select(find) if not recipe.hidden(d)]
    return next((i for i, d in enumerate(shown) if d is el), -1)


def _steps(find: str, el: Tag, root: Tag, start: str) -> dict[str, Any] | None:
    """The nth shown one of a kind under a result, or the page's main part."""
    n = _order(el, root, find)
    if not 0 <= n <= 9:
        return None
    return {"v": 1, "from": start, "steps": [{"find": find}, VISIBLE, {"nth": n}]}


def _by_words(el: Tag, root: Tag) -> Iterator[dict[str, Any]]:
    """The element by LinkedIn's own words before it: the first of its kind in the part after them."""
    before = [
        d
        for d in el.find_all_previous(re.compile("^(?:h[1-4]|dt|p|span)$"), limit=12)
        if table.phrase(norm(d)) and not recipe.hidden(d) and (d.parent is root or root in d.parents)
    ]
    for label in before[:2]:
        head = [{"find": label.name}, {"text": [norm(label)]}, VISIBLE, {"outside": ASIDE}]
        yield {"v": 1, "from": "main", "steps": [*head, {"next": el.name}, {"nth": 0}]}
        tail = [{"part": 3}, {"next": "*"}, {"find": el.name}, {"nth": 0}]
        yield {"v": 1, "from": "main", "steps": [*head, *tail]}


def _known(key: str) -> list[str]:
    """The labels a pairs place reads."""
    labels: list[str] = table.place(key).get("expect", {}).get("labels", {}).get("set", [])
    return labels


def _inside(label: Tag, value: Tag, known: list[str]) -> Iterator[Candidate]:
    """How to read parts labelled only for a screen reader, each holding its value."""
    for find in dict.fromkeys([_quoted("role", str(label.get("role") or "")) or label.name, label.name]):
        head = [{"find": f"{find}[aria-label]"}, {"label": known}, VISIBLE, {"outside": ASIDE}]
        way = [{"find": value.name}, VISIBLE, {"nth": 0}]
        yield [{"v": 1, "from": "main", "steps": head, "value": way}]


def _ways(label: str, value: str, known: list[str]) -> Iterator[Candidate]:
    """How to read labels and their values, drawn as these elements."""
    head = [{"find": label}, {"text": known}, VISIBLE, {"outside": ASIDE}]
    for way in (
        [{"next": value}],
        [{"part": 3}, {"next": value}, {"nth": 0}],
        [{"part": 3}, {"next": "*"}, {"find": value}, VISIBLE, {"nth": 0}],
        [{"part": 4}, {"next": "*"}, {"find": value}, VISIBLE, {"nth": 0}],
    ):
        yield [{"v": 1, "from": "main", "steps": head, "value": way}]


def _pairs(page: Page, key: str) -> Iterator[Candidate]:
    """How the labels read on a page are drawn, and how to come from each to its value."""
    known, truth = _known(key), page.truth(key)
    for label, value in zip(truth[::2], truth[1::2], strict=False):
        if norm(label) in known:
            yield from _ways(label.name, value.name, known)
            return
        if recipe.labelled(label) in known:
            yield from _inside(label, value, known)
            return


def _main(page: Page) -> Tag:
    return page.soup.select_one("main") or page.soup.body or page.soup


def _saying(page: Page) -> list[Tag]:
    """The elements with words of their own in the page's main part, shown, not a menu's or side column's."""
    return [
        el
        for el in _main(page).find_all(True)
        if any(isinstance(c, NavigableString) and c.strip() for c in el.children)
        and not recipe.hidden(el)
        and soupsieve.closest(ASIDE, el) is None
    ]


def _labelled(page: Page, key: str) -> Iterator[Candidate]:
    """On a page the facts are gone from: how the labels are drawn there, and the first words after each."""
    known, said = _known(key), _saying(page)
    drawn = Counter[tuple[str, str]]()
    for label, value in pairwise(el for el in said if norm(el) in known or not table.phrase(norm(el))):
        if norm(label) in known and norm(value) not in known:
            drawn[label.name, value.name] += 1
    for (label_tag, value_tag), _ in drawn.most_common(2):
        yield from _ways(label_tag, value_tag, known)
    for value in said:
        around = next((p for p in _around(value, None) if recipe.labelled(p) in known), None)
        if around is not None:
            yield from _inside(around, value, known)
            return


def _alike(page: Page, read: Sequence[Tag]) -> list[Tag]:
    """On a page the place is gone from: the elements saying what was read on the others."""
    words = {norm(el) for el in read if table.phrase(norm(el))}
    return [el for el in _saying(page) if norm(el) in words or says_the_same(el, read)][:2]


def _for(page: Page, key: str, cards: Sequence[Tag] | None, els: Sequence[Tag]) -> Iterator[Candidate]:
    """How to find one of these elements of a page again."""
    first = table.place(key).get("mode") == "first"
    for el in els:
        card = next((c for c in cards or () if any(p is c for p in el.parents)), None)
        if cards is not None and card is None:
            continue
        root, start = (card, "scope") if card is not None else (_main(page), "main")
        for s in _by_marks(el, card):
            # A place read by recipe: the shown one, as the companion's own recipes ask.
            shown = {"v": 1, "from": start, "steps": [{"find": s}, VISIBLE, {"nth": 0}]}
            yield [shown if first and key in table.RECIPES else s]
        if not first:
            continue
        if table.phrase(norm(el)):
            steps = [{"find": el.name}, {"text": [norm(el)]}, VISIBLE, {"outside": ASIDE}, {"nth": 0}]
            yield [{"v": 1, "from": start, "steps": steps}]
        for find in dict.fromkeys([*marks(el)[:1], el.name]):
            if nth := _steps(find, el, root, start):
                yield [nth]
        if card is None:
            for beside in _by_words(el, root):
                yield [beside]


def _new(out: list[Candidate], more: Iterable[Candidate], most: int) -> None:
    """Adds those not there yet, at most so many."""
    fresh = (c for c in more if c not in out)
    out.extend(islice(fresh, max(0, min(most, MOST - len(out)))))


def candidates(pages: Sequence[Page], key: str, cards: dict[str, list[Tag] | None]) -> list[Candidate]:
    """Candidates for a place from the pages: first those rescued after LinkedIn's change, then those it is
    gone from, then those the read worked on. cards: the results the place is in on each page (None: none)."""
    pairs = table.place(key).get("mode") == "pairs"

    def of(page: Page) -> Iterator[Candidate]:
        if pairs:
            return _pairs(page, key)
        return _for(page, key, cards.get(page.id), page.truth(key)[:FROM_EACH])

    out: list[Candidate] = []
    for page in pages:
        if page.kind == "rescued" and page.truth(key):
            _new(out, of(page), MOST)
    read = [el for p in pages for el in p.truth(key)[:1]]
    before = len(out)
    for page in pages:
        if page.kind != "worked" and not page.truth(key) and page.looked(key):
            here = _labelled(page, key) if pairs else _for(page, key, cards.get(page.id), _alike(page, read))
            _new(out, here, MOST_ALIKE - (len(out) - before))
    for page in pages:
        if page.kind == "worked" and page.truth(key):
            _new(out, of(page), MOST)
    return out
