"""Find recipes on the AI worker (1.264.0): a place on LinkedIn's page described as a few steps, checked and
tried on a page sample by the same rules as the companion's (findrecipe.js) and the server's
(domain_recipe.go); testdata/recipecases.json holds the cases all three pass.

A recipe is data, never code: {"v": 1, "from": "document"|"main"|"scope", "steps": [...], "value"?: [...]},
each step one operation that only finds or filters elements. On a sample "visible" is no hidden attribute on
or around it.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterable, Sequence
from typing import Any
from urllib.parse import urlsplit

import soupsieve
from bs4 import BeautifulSoup, Tag

from . import companion_fix_table as table
from .companion_fix_page import Page, css, norm, readable, text_of

MAX_STEPS = 8
MAX_VALUE = 6
MAX_RECIPES = 4
MAX_BYTES = 2048
MAX_WORKING = 2000
MAX_PHRASES = 8
SIBLINGS = 3
SKIP = "skip"  # a newer recipe this version cannot read

SELECTOR_OPS = ("find", "up", "next", "prev", "is", "not", "inside", "outside", "has")
OPS = (*SELECTOR_OPS, "part", "keep", "text", "textStarts", "label", "named", "links", "outer", "nth")
LINKS = {"in": "/in/", "company": "/company/", "jobs": "/jobs/"}

Recipe = dict[str, Any]


def _int(value: object, low: int, high: int) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and low <= value <= high


def _phrases(op: str, value: object) -> str:
    if not isinstance(value, list) or not 1 <= len(value) <= MAX_PHRASES:
        return f"{op}: not 1 to 8 phrases"
    return "" if all(table.phrase(p) for p in value) else f"{op}: a phrase not of LinkedIn's words"


def _value_problem(op: str, value: object) -> str:
    """Why a step without a selector breaks the rules, "" when it does not."""
    if op in ("text", "textStarts", "label"):
        return _phrases(op, value)
    good = {
        "part": _int(value, 1, 4),
        "nth": _int(value, -1, 9),
        "keep": value == "visible",
        "links": isinstance(value, str) and value in LINKS,
    }.get(op, value is True)
    says = {
        "part": "part is not 1 to 4",
        "nth": "nth is not -1 to 9",
        "keep": 'keep is not "visible"',
        "links": "links is not in, company or jobs",
    }.get(op, f"{op} is not true")
    return "" if good else says


def _step_problem(step: object) -> str:  # noqa: PLR0911 - one answer for each rule
    if not isinstance(step, dict):
        return "a step is not an object"
    ops = [k for k in step if k in OPS]
    if len(ops) != 1:
        return "a step has two operations" if ops else "a step has no known operation"
    op = ops[0]
    if any(k != op and not (op == "up" and k == "max") for k in step):
        return "a step has an extra key"
    if op not in SELECTOR_OPS:
        return _value_problem(op, step[op])
    if not readable(step[op]):
        return f"{op}: not a selector the companion takes"
    if "max" in step and not _int(step["max"], 1, 12):
        return "up: max is not 1 to 12"
    return ""


def _steps_problem(steps: object, most: int, what: str) -> str:
    if not isinstance(steps, list) or not 1 <= len(steps) <= most:
        return f"{what}: not 1 to {most} steps"
    return next((why for why in map(_step_problem, steps) if why), "")


def valid(recipe: object, *, pairs: bool = False) -> str:  # noqa: PLR0911 - one answer for each rule
    """Why a recipe breaks the rules, "" when it follows them, SKIP for a newer one."""
    if not isinstance(recipe, dict):
        return "a recipe is not an object"
    v = recipe.get("v")
    if _int(v, 2, 10**9):
        return SKIP
    if not _int(v, 1, 1):
        return "v is not 1"
    if len(json.dumps(recipe, ensure_ascii=False, separators=(",", ":")).encode()) > MAX_BYTES:
        return "over 2 KB"
    if any(k not in ("v", "from", "steps", "value") for k in recipe):
        return "an extra key"
    if recipe.get("from") not in ("document", "main", "scope"):
        return "from is not document, main or scope"
    if why := _steps_problem(recipe.get("steps"), MAX_STEPS, "steps"):
        return why
    if pairs != ("value" in recipe):
        return "a pairs place needs a value" if pairs else "only a pairs place has a value"
    return _steps_problem(recipe["value"], MAX_VALUE, "value") if pairs else ""


def selectors_in(recipe: Recipe) -> list[str]:
    """Every selector a recipe's steps hold."""
    steps = [*recipe.get("steps", ()), *recipe.get("value", ())]
    return [step[op] for step in steps for op in SELECTOR_OPS if op in step]


# ---- what the steps ask of an element


def hidden(el: Tag) -> bool:
    return el.has_attr("hidden") or any(p.has_attr("hidden") for p in el.parents)


def labelled(el: Tag) -> str:
    """The name an element gives itself for a screen reader (its aria-label), as norm writes words."""
    return " ".join(str(el.get("aria-label") or "").split()).lower()


def label_of(el: Tag, known: Iterable[str]) -> str:
    """What a label says: its words, or the name it gives itself when only that is a known label."""
    said, name = norm(el), labelled(el)
    return name if name in known and said not in known else said


def named(words: str) -> bool:
    """Names something: 1 to 12 words, one of them at least not LinkedIn's own."""
    parts = words.split()
    return 1 <= len(parts) <= 12 and any(not table.linkedins(w) for w in parts)


def links_to(el: Tag, kind: str) -> bool:
    """Whether the element is, holds or is inside a link to that kind of LinkedIn page."""
    want = LINKS.get(kind)

    def goes(a: Tag) -> bool:
        url = urlsplit(str(a.get("href") or ""))
        host = (url.hostname or "www.linkedin.com").lower()
        return url.path.startswith(want or "\0") and (
            host == "linkedin.com" or host.endswith(".linkedin.com")
        )

    around = el if el.name == "a" and el.has_attr("href") else el.find_parent("a", href=True)
    return (isinstance(around, Tag) and goes(around)) or any(goes(a) for a in el.select("a[href]"))


def holds_link(el: Tag, kind: str) -> bool:
    """Whether a link to that kind of LinkedIn page is inside the element (as in a result), not around it."""
    return any(links_to(a, kind) for a in el.select("a[href]"))


def starts(text: str, phrase: str) -> bool:
    return text == phrase or (text.startswith(phrase) and not re.match("[a-z0-9]", text[len(phrase) :]))


# ---- running a recipe


class TooManyError(Exception):
    """A step's elements are ever over 2000: the recipe finds none."""


class _Run:
    def __init__(self, page: Page, root: Tag) -> None:
        self.page, self.root = page, root

    def ordered(self, els: Iterable[Tag]) -> list[Tag]:
        once = {id(el): el for el in els}
        if len(once) > MAX_WORKING:
            raise TooManyError
        return sorted(once.values(), key=lambda el: self.page.at.get(id(el), -1))

    def parent(self, el: Tag) -> Tag | None:
        """The element around it, never above the root (a page's own top is no element)."""
        if el is self.root:
            return None
        return el.parent if isinstance(el.parent, Tag) and not isinstance(el.parent, BeautifulSoup) else None

    def up(self, el: Tag, selector: str, most: int) -> Tag | None:
        around = self.parent(el)
        for _ in range(most):
            if around is None:
                return None
            if soupsieve.match(selector, around):
                return around
            around = self.parent(around)
        return None

    def part(self, el: Tag, most: int) -> Tag:
        for _ in range(most):
            around = self.parent(el)
            if el.find_next_sibling(True) is not None or around is None or around is self.root:
                break
            el = around
        return el

    def beside(self, el: Tag, selector: str, *, after: bool) -> Tag | None:
        """Of the next (previous) 3 siblings, the first that matches or holds a match: it, or that match."""
        if el is self.root:
            return None
        near = el.find_next_siblings if after else el.find_previous_siblings
        for sibling in near(True, limit=SIBLINGS):
            if soupsieve.match(selector, sibling):
                return sibling
            inside = sibling.select_one(selector)
            if inside is not None:
                return inside
        return None

    def step(self, step: dict[str, Any], els: list[Tag]) -> list[Tag]:
        op = next(k for k in step if k in OPS)
        value: Any = css(step[op]) if op in SELECTOR_OPS else step[op]
        if op == "find":
            return self.ordered(d for el in els for d in el.select(value))
        if op == "up":
            return self.ordered(n for el in els if (n := self.up(el, value, step.get("max", 6))) is not None)
        if op == "part":
            return self.ordered(self.part(el, value) for el in els)
        if op in ("next", "prev"):
            got = (self.beside(el, value, after=op == "next") for el in els)
            return self.ordered(n for n in got if n is not None)
        els = [el for el in els if not isinstance(el, BeautifulSoup)]
        if op == "nth":
            return els[value:][:1] if value >= 0 else els[-1:]
        ids = {id(el) for el in els}
        keep: dict[str, Callable[[Tag], bool]] = {
            "is": lambda el: soupsieve.match(value, el),
            "not": lambda el: not soupsieve.match(value, el),
            "inside": lambda el: soupsieve.closest(value, el) is not None,
            "outside": lambda el: soupsieve.closest(value, el) is None,
            "has": lambda el: el.select_one(value) is not None,
            "keep": lambda el: not hidden(el),
            "text": lambda el: len(norm(el)) <= 60 and norm(el) in value,
            "textStarts": lambda el: any(starts(norm(el), p) for p in value),
            "label": lambda el: labelled(el) in value,
            "named": lambda el: named(text_of(el)),
            "links": lambda el: links_to(el, value),
            "outer": lambda el: not any(id(p) in ids for p in el.parents),
        }
        return [el for el in els if keep[op](el)]

    def steps(self, steps: Sequence[dict[str, Any]], start: Tag) -> list[Tag]:
        els = [start]
        for step in steps:
            if not els:
                return []
            els = self.step(step, els)
        return els


def _root(page: Page, recipe: Recipe, scope: Tag | None) -> Tag | None:
    if recipe["from"] == "scope":
        return scope
    if recipe["from"] == "document":
        return page.soup
    return page.soup.select_one("main") or page.soup.body


def run(page: Page, recipe: Recipe, scope: Tag | None = None) -> list[Tag]:
    """The elements a recipe finds on the page, in its order ([]: none, or it cannot run)."""
    if valid(recipe, pairs="value" in recipe):
        return []
    root = _root(page, recipe, scope)
    if root is None:
        return []
    try:
        return _Run(page, root).steps(recipe["steps"], root)
    except TooManyError:
        return []


def value(page: Page, recipe: Recipe, label: Tag, scope: Tag | None = None) -> Tag | None:
    """A pairs recipe's value for one label: the first element its value steps find from the label."""
    root = _root(page, recipe, scope)
    if root is None or "value" not in recipe:
        return None
    try:
        return next(iter(_Run(page, root).steps(recipe["value"], label)), None)
    except TooManyError:
        return None
