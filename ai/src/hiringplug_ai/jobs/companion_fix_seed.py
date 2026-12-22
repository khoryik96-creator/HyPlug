"""Candidates made without the AI (1.255.0): where a place's thing was read (a page a generic recipe rescued,
or one the read worked on) says which element it is, and that element's own lasting marks say how to find it
again: LinkedIn's component name, test id or view name, its role and label, the nearest part of the page with
such a mark, or LinkedIn's own words beside it. Each is only a candidate, tried on every page like the AI's
(companion_fix_score); nothing of a person, nor of what a sample masks, is ever in one.
"""

from __future__ import annotations

import re
from collections.abc import Iterator, Sequence
from typing import Any

from bs4 import Tag

from . import companion_fix_recipe as recipe
from . import companion_fix_table as table
from .companion_fix_expect import ASIDE
from .companion_fix_page import Page, norm, readable, real
from .companion_fix_score import generated

MOST = 16  # candidates tried for a place (the best few are kept by their score)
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


def _pairs(page: Page, key: str) -> Iterator[Candidate]:
    """How the labels read on a page are drawn, and how to come from each to its value."""
    known = table.place(key).get("expect", {}).get("labels", {}).get("set", [])
    truth = page.truth(key)
    for label, value in zip(truth[::2], truth[1::2], strict=False):
        if norm(label) not in known:
            continue
        head = [{"find": label.name}, {"text": known}, VISIBLE, {"outside": ASIDE}]
        for way in (
            [{"next": value.name}],
            [{"part": 3}, {"next": value.name}, {"nth": 0}],
            [{"part": 3}, {"next": "*"}, {"find": value.name}, VISIBLE, {"nth": 0}],
        ):
            yield [{"v": 1, "from": "main", "steps": head, "value": way}]
        return


def _for(page: Page, key: str, cards: Sequence[Tag] | None) -> Iterator[Candidate]:
    place = table.place(key)
    main = page.soup.select_one("main") or page.soup.body or page.soup
    for el in page.truth(key)[:FROM_EACH]:
        card = next((c for c in cards or () if any(p is c for p in el.parents)), None)
        if cards is not None and card is None:
            continue
        for s in _by_marks(el, card):
            yield [s]
        if place.get("mode") != "first":
            continue
        root, start = (card, "scope") if card is not None else (main, "main")
        for find in dict.fromkeys([*marks(el)[:1], el.name]):
            if steps := _steps(find, el, root, start):
                yield [steps]
        if card is None:
            for steps in _by_words(el, main):
                yield [steps]


def candidates(pages: Sequence[Page], key: str, cards: dict[str, list[Tag] | None]) -> list[Candidate]:
    """Candidates for a place from the pages it was read on, those rescued after LinkedIn's change first.
    cards: the results the place is in on each page (None: it is in none)."""
    out: list[Candidate] = []
    read = sorted((p for p in pages if p.truth(key)), key=lambda p: p.kind != "rescued")
    for page in read:
        pairs = table.place(key).get("mode") == "pairs"
        for c in _pairs(page, key) if pairs else _for(page, key, cards.get(page.id)):
            if c not in out:
                out.append(c)
            if len(out) >= MOST:
                return out
    return out
