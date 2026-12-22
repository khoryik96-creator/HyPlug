"""Candidates for a broken place, tried on every page sample and scored (1.255.0).

- A page the read failed or was rescued on passes when the value finds the right kind of thing there
  (companion_fix_expect), and on a rescued one what the rescue read.
- A page the read worked on passes when the place still reads there what it read: a candidate that finds
  something else on one is never proposed, however well it does elsewhere.
- What is served keeps the places' values in use: the selectors in use first when they find nothing on the
  pages that fail (working pages then read exactly as before), else after the new ones without those that
  find something wrong now. Recipes are served alone: the companion tries its own after them.
- high confidence: right on two or more of the pages that fail and wrong on none, a page that worked still
  read as it was, no class name LinkedIn generates, and confirmed: it finds by itself what was read on a page
  that worked or was rescued, or the place has a check of its own that a wrong thing would not pass (its
  labels, a link, dates). A title and a place are both one line of text: only a page that was read can tell
  them apart. The server decides again (domain_heal.go sure).
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Any

from bs4 import Tag

from . import companion_fix_kinds as kinds
from . import companion_fix_recipe as recipe
from . import companion_fix_table as table
from .companion_fix_expect import (
    ELSE,
    Read,
    Value,
    agrees,
    by_selectors,
    problem,
    read_value,
    says_the_same,
)
from .companion_fix_page import MAX_LIST, Page, norm, readable, real

HIGH, MEDIUM = "high", "medium"
MIXED = 4  # the best candidates tried together, when none is right on every page
OTHER_FACTS = "it found other facts than their labels say"
ONLY_A_SAMPLE = "it looked for a word or number only the page sample has"
TELLS = frozenset(
    {"labels", "link", "date", "starts"}
)  # what a place expects that a wrong thing would not pass

STABLE = re.compile(r"\[\s*(?:data-|componentkey|aria-|role|id\b|placeholder|name\b|href)", re.IGNORECASE)
_CLASS = re.compile(r"\.(-?[A-Za-z_][\w-]*)")


def generated(selector: str) -> bool:
    """Whether it stands on a class name LinkedIn's build makes up ("b9rkva"): its next release changes it."""
    plain = re.sub(r"\[[^\]]*\]", "", selector)
    return any(
        (re.search(r"\d", c) and re.search("[A-Za-z]", c) and not re.search("[-_]", c))
        or (len(c) <= 8 and not re.search("[-_]", c) and not re.search("[aeiou]", c.lower()))
        or re.search(r"(?:^|[-_])(?=[a-z]*\d)(?=\d*[a-z])[a-z\d]{5,}$", c)
        for c in _CLASS.findall(plain)
    )


def stability(value: Value) -> float:
    """How likely it is to outlive LinkedIn's next change: words and named marks, not places in a list."""
    score = 0.0
    for r in value.get("recipes", ()):
        steps = [*r["steps"], *r.get("value", ())]
        score += 6 * any("text" in s or "textStarts" in s for s in steps) - len(steps)
        score -= 3 * sum(s.get("nth", 0) not in (0, -1) for s in steps)
    sels = [
        *value.get("selectors", ()),
        *(s for r in value.get("recipes", ()) for s in recipe.selectors_in(r)),
    ]
    for s in sels:
        score += 5 * bool(STABLE.search(s)) - 15 * generated(s)
        score -= 3 * s.count(":nth-") + len(re.findall(r"[ >+~]+", re.sub(r"\[[^\]]*\]", "", s).strip()))
    return score / max(1, len(value.get("recipes", ())) or len(sels))


@dataclass(frozen=True)
class Fact:
    """What a label's value looks like in a sample: LinkedIn's words in it, whether it is a web address."""

    words: frozenset[str]
    address: bool

    @classmethod
    def of(cls, value: Tag) -> Fact:
        words = norm(value).split()
        return cls(frozenset(w for w in words if w in table.WORDS), len(words) == 1 and "#" in words[0])

    def common(self, other: Fact) -> Fact:
        return Fact(self.words & other.words, self.address and other.address)


@dataclass
class Scored:
    """A candidate tried on every page: what would be served (value), how it did, and what was wrong."""

    key: str
    value: Value
    new: list[Any]  # its new selectors or recipes
    source: str  # ai or seed
    results: list[dict[str, Any]] = field(default_factory=list)
    problems: Counter[str] = field(default_factory=Counter)
    refused: str = ""  # why it may never be proposed
    primary: bool | None = None  # right on the page the fix was asked for (None: not said)
    found: int = 0
    confirmed: int = 0  # pages where it finds, by itself, what was read there

    def tried(self, *, passed: bool, worked: bool) -> int:
        return sum(r["passed"] is passed and (r["kind"] == "worked") is worked for r in self.results)

    @property
    def fits(self) -> bool:
        """Whether it may be proposed: right on the page asked for and most that fail, never harmful."""
        right, wrong = self.tried(passed=True, worked=False), self.tried(passed=False, worked=False)
        bad = self.refused or self.primary is False or self.tried(passed=False, worked=True)
        return not bad and right > 0 and right >= wrong

    @property
    def confidence(self) -> str:
        parts = [s for p in self.new for s in (recipe.selectors_in(p) if isinstance(p, dict) else [p])]
        sure = (
            self.fits
            and self.tried(passed=True, worked=False) >= 2
            and not self.tried(passed=False, worked=False)
            and self.tried(passed=True, worked=True) > 0
            and (self.confirmed > 0 or TELLS & set(table.place(self.key).get("expect", {})))
            and not any(generated(s) for s in parts)
        )
        return HIGH if sure else MEDIUM

    def why(self) -> str:
        """What was wrong with it, in plain words."""
        return self.refused or next((w for w, _ in self.problems.most_common(1)), "no page could say")

    @property
    def rank(self) -> tuple[bool, bool, float]:
        right, wrong = self.tried(passed=True, worked=False), self.tried(passed=False, worked=False)
        share = right / max(1, right + wrong)
        size = sum(len(str(p)) for p in self.new)
        points = 100 * share + 10 * min(self.confirmed, 3) + stability(self._mine()) - size / 50
        return self.fits, self.confidence == HIGH, points

    def _mine(self) -> Value:
        return {next(iter(self.value)): self.new}


class Readings:
    """The pages as the places' values in use read them, a fixed place's new value taking over."""

    def __init__(self, pages: Sequence[Page], current: dict[str, list[Value]]) -> None:
        self.pages = pages
        self.current = current
        self._cards: dict[tuple[str, str], list[Tag]] = {}
        self._places: dict[tuple[str, str], list[Tag]] = {}

    def selectors(self, key: str) -> list[str]:
        return [s for v in self.current.get(key, ()) for s in v.get("selectors", ())]

    def cards(self, page: Page, key: str) -> list[Tag] | None:
        """The results a place is looked for in, as the pages read them now (None: it is in none)."""
        scope = str(table.place(key).get("scope") or "")
        if key not in kinds.PARENTS and not scope:
            return None
        parents = kinds.PARENTS.get(key) or (scope,)
        at = (page.id, parents[0])
        if at not in self._cards:
            read = {p: self.now(page, p).els for p in parents if self.now(page, p).right}
            self._cards[at] = kinds.cards_for(key, read) if key in kinds.PARENTS else read.get(scope, [])
        return self._cards[at]

    def read(self, page: Page, key: str, values: Iterable[Value]) -> Read:
        """What the first of the values finding it right finds; else what the first finding anything does."""
        wrong = Read()
        cards = self.cards(page, key) if key in table.PLACES else None
        for v in values:
            within = cards if v.get("recipes") or key in kinds.PARENTS else None
            got = read_value(page, key, v, within, self.selectors(key))
            if got.right:
                return got
            wrong = got if wrong.nothing else wrong
        return wrong

    def now(self, page: Page, key: str) -> Read:
        """What the values in use find; on a page only a rescue read, those without the rescue."""
        values = self.current.get(key, [])
        rescue = table.place(key).get("fallbackFrom")
        if page.kind == "rescued" and rescue is not None and key in table.RECIPES:
            generic = table.RECIPES[key][rescue:]
            values = [
                {"recipes": [r for r in v["recipes"] if r not in generic]} if v.get("recipes") else v
                for v in values
            ]
        return self.read(page, key, values)

    def _blind(self, page: Page, key: str, values: Iterable[Value]) -> bool:
        """Whether the page cannot say: the values' steps start from a result, and it has none."""
        return self.cards(page, key) == [] and any(v.get("recipes") for v in values)

    def works(self, page: Page, key: str) -> bool | None:
        """Whether the place is still found there; None when the page cannot say (cut, or no results)."""
        if self._blind(page, key, self.current.get(key, ())):
            return None
        got = self.now(page, key)
        if got.right:
            return True
        old = self.selectors(key)
        if any(not problem(key, el, old) for el in page.select(old) or ()):
            return True
        return None if page.cut and got.nothing else False

    def broken(self, key: str) -> bool:
        """Whether a fix should be made for the place: gone from the page asked for, or from most that fail;
        not one that the read does without on every page it worked on."""
        failing = [p for p in self.pages if p.kind != "worked" and p.looked(key)]
        gone = [p for p in failing if self.works(p, key) is False]
        if not gone or not (gone[0].primary or 2 * len(gone) > len(failing)):
            return False
        worked = [p for p in self.pages if p.kind == "worked"]
        return not worked or any(p.truth(key) or self.works(p, key) for p in worked)

    def _after(self, key: str, value: Value) -> list[Value]:
        """The values in use the companion tries after a new one: its own recipes, whatever the new one is.
        New selectors for a place read by selectors are served with those in use among them (_selectors)."""
        return self.current.get(key, []) if value.get("recipes") or key in table.RECIPES else []

    def take(self, key: str, value: Value) -> None:
        """Reads with the place's new value from here on."""
        self.current[key] = [value, *self._after(key, value)]
        self._cards.clear()

    # ---- candidates

    def _truth(self, page: Page, key: str) -> list[Tag]:
        """What was read on the page: as its sample says, else (where it worked) as the values in use read."""
        if page.truth(key) or page.kind != "worked":
            return page.truth(key)
        now = self.read(page, key, self.current.get(key, ()))
        return now.els if now.right else []

    def _dropped(self, key: str, selector: str) -> str:
        """Why a new selector is left out: nothing where the read fails, or the wrong thing anywhere."""
        old, helps = self.selectors(key), False
        for page in self.pages:
            cards = (self.cards(page, key) or ()) if key in kinds.PARENTS else ()
            got = by_selectors(page, key, [selector], cards, old)
            truth = self._truth(page, key)
            if page.kind == "worked":
                if got.right and truth and not agrees(key, got.els, truth):
                    return ELSE
            elif got.right and (not truth or agrees(key, got.els, truth)):
                helps = True
            elif not got.nothing and page.looked(key):
                return got.wrong or ELSE
        return "" if helps else Read().wrong

    def _selectors(self, key: str, new: Sequence[str]) -> tuple[list[str], list[str], Counter[str]]:
        """What would be served for new selectors, those that help, and why the others were left out."""
        problems = Counter[str]()
        old = self.selectors(key)
        keep = list[str]()
        for s in dict.fromkeys(new):
            why = self._dropped(key, s) if s not in old else "it is in use already"
            if why:
                problems[why] += 1
            else:
                keep.append(s)
        failing = [p for p in self.pages if p.kind != "worked" and p.looked(key)]

        def reads(s: str) -> list[Read]:
            return [by_selectors(p, key, [s], (), old) for p in failing]

        if not any(r.els for s in old for r in reads(s)):
            return [*old[: MAX_LIST - len(keep)], *keep], keep, problems
        harmless = [s for s in old if all(r.nothing or r.right for r in reads(s))]
        return [*keep, *harmless][:MAX_LIST], keep, problems

    def _served(self, key: str, new: Sequence[Any], source: str) -> Scored:
        if new and isinstance(new[0], dict):
            own = table.RECIPES.get(key, [])
            kept = [r for v in self.current.get(key, ()) for r in v.get("recipes", ()) if r not in own]
            recipes = [*new, *(r for r in kept if r not in new)][: recipe.MAX_RECIPES]
            return Scored(key, {"recipes": recipes}, list(new), source)
        value, keep, problems = self._selectors(key, new)
        out = Scored(key, {"selectors": value}, keep, source, problems=problems)
        if not keep:
            out.refused = next(iter(problems), Read().wrong)
        return out

    def score(self, key: str, new: Sequence[Any], source: str) -> Scored:
        """A candidate (its new selectors, or its recipes) tried on every page."""
        why = unusable(key, new)
        if why:
            return Scored(key, {}, list(new), source, refused=why, problems=Counter({why: 1}))
        out = self._served(key, new, source)
        if out.refused:
            return out
        for page in self.pages:
            passed, count, why = self._on(page, key, out.value)
            if passed is None:
                continue
            if why:
                out.problems[why] += 1
            result = {"sample": page.id, "kind": page.kind, "passed": passed, "found": count}
            out.results.append({**result, **({"check": why} if why else {})})
            if page.primary:
                out.primary = passed
            if page.kind != "worked" and passed and (page.primary or not out.found):
                out.found = count
        out.confirmed = self._confirmed(key, {next(iter(out.value)): out.new})
        return out

    def _on(self, page: Page, key: str, value: Value) -> tuple[bool | None, int, str]:
        """How a value does on a page: passed (None: the page cannot say), how many, what was wrong."""
        if self._blind(page, key, [value]) or not page.looked(key):
            return None, 0, ""
        truth, alone = self._truth(page, key), self.read(page, key, [value])
        if page.kind != "worked":
            now = self.now(page, key)
            truth = truth or (now.els if now.right else [])
            if alone.nothing and (page.cut or (now.right and value.get("recipes"))):
                return None, 0, ""
            if alone.right and (else_ := self._else(key, alone.els, truth)):
                return False, alone.count, else_
            # Still found there without it: nothing to learn, as long as it does no harm.
            return None if alone.right and now.right else alone.right, alone.count, alone.wrong
        if not truth:
            return None, 0, ""
        after = self._after(key, value)
        got = self.read(page, key, [value, *after]) if after else alone
        same = got.right and agrees(key, got.els, truth)
        return same, got.count, "" if same else ELSE

    def _facts(self, key: str) -> dict[str, Fact]:
        """What each label's value looked like on the pages the facts were read on."""
        out: dict[str, Fact] = {}
        for page in self.pages:
            truth = self._truth(page, key)
            for label, value in zip(truth[::2], truth[1::2], strict=False):
                got, name = Fact.of(value), norm(label)
                out[name] = out[name].common(got) if name in out else got
        return out

    def _else(self, key: str, els: Sequence[Tag], truth: Sequence[Tag]) -> str:
        """Why what a value found where the read failed is not what the place finds ("": it is)."""
        if truth and not agrees(key, els, truth):
            return ELSE
        return OTHER_FACTS if self._mixed_up(key, els) else ""

    def _mixed_up(self, key: str, els: Sequence[Tag]) -> bool:
        """Whether a label got another's value (the next one's, say): a company size without "employees", an
        industry with it, a website that is no address."""
        if table.place(key).get("mode") != "pairs":
            return False
        known = self._facts(key)
        for label, value in zip(els[::2], els[1::2], strict=False):
            got, mine = Fact.of(value), known.get(norm(label))
            others = {w for name, fact in known.items() if name != norm(label) for w in fact.words}
            if mine and (not mine.words <= got.words or (mine.address and not got.address)):
                return True
            if got.words & (others - (mine.words if mine else set())):
                return True
        return False

    def _confirmed(self, key: str, mine: Value) -> int:
        """On how many pages the new part by itself finds what was read there, or on one the read failed on,
        what says the same as was read on the others (the company asked for)."""
        others = [el for p in self.pages for el in self._truth(p, key)[:1]]
        read = 0
        for page in self.pages:
            truth = self._truth(page, key)
            if self._blind(page, key, [mine]) or not page.looked(key):
                continue
            got = self.read(page, key, [mine])
            if got.right:
                read += agrees(key, got.els, truth) if truth else says_the_same(got.els[0], others)
        return read

    def best(self, tried: Sequence[Scored]) -> Scored | None:
        """The best candidate that may be proposed; the best few together when none is right on every page."""
        ranked = sorted((c for c in tried if c.value), key=lambda c: c.rank, reverse=True)
        if not ranked:
            return None
        top = ranked[0]
        for other in ranked[1:MIXED]:
            if not top.tried(passed=False, worked=False):
                break
            if next(iter(other.value)) != next(iter(top.value)):
                continue
            most = 4 if "selectors" in top.value else recipe.MAX_RECIPES
            new = [*top.new, *(p for p in other.new if p not in top.new)][:most]
            both = self.score(top.key, new, "ai" if "ai" in (top.source, other.source) else "seed")
            top = max(top, both, key=lambda c: c.rank)
        return top if top.fits else None


def _bad_recipe(key: str, given: object) -> str:
    why = recipe.valid(given, pairs=table.place(key).get("mode") == "pairs")
    if why or not isinstance(given, dict):
        return f"its steps break the rules ({why})"
    return "" if all(real(s) for s in recipe.selectors_in(given)) else ONLY_A_SAMPLE


def unusable(key: str, new: Sequence[Any]) -> str:
    """Why the companion would not take a candidate for the place at all ("": it would)."""
    mode = table.place(key).get("mode", "all")
    if not new or table.pinned(key):
        return "it was no list of selectors or recipes"
    if isinstance(new[0], dict):
        if mode not in ("first", "pairs") or len(new) > recipe.MAX_RECIPES:
            return "it gave steps for a place found by selectors only"
        return next((why for r in new if (why := _bad_recipe(key, r))), "")
    if mode == "pairs":
        return "it gave selectors for a place read by its labels"
    if not all(readable(s) for s in new):
        return "it gave a selector the companion does not take"
    return "" if all(real(s) for s in new) else ONLY_A_SAMPLE
