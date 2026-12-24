"""Candidates for a broken place, tried on every page sample and scored (1.264.0).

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
  them apart. One that goes by a place in a list alone ("the first paragraph") is not confirmed by a page from
  before the change: LinkedIn moves lines about too. The server decides again (domain_heal.go sure).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Sequence
from typing import Any

from bs4 import Tag

from . import companion_fix_kinds as kinds
from . import companion_fix_recipe as recipe
from . import companion_fix_table as table
from . import companion_fix_tell as tell
from .companion_fix_expect import (
    ELSE,
    Read,
    Value,
    agrees,
    by_selectors,
    outermost,
    problem,
    says_the_same,
)
from .companion_fix_page import MAX_LIST, Page, norm
from .companion_fix_reading import Reading
from .companion_fix_scored import Fact, Scored, labels_of, unusable

MIXED = 4  # the best candidates tried together, when none is right on every page
TOO_LITTLE = "it found a part of the page holding far less than where the read worked"
NO_LINK = "it found a part of each result, not the result with its link"
OTHER_LINK = "it found the link to something else"
OTHER_LINE = "it found another line of each result"
ONLY_WORDS = "it found only LinkedIn's own words, not what the read needs"
MORE = "the page has more results than it found"
OTHER_FACTS = "it found other facts than their labels say"


class Readings(Reading):
    """The pages, and a place's candidates tried on each."""

    def _dropped(self, key: str, selector: str) -> str:
        """Why a new selector is left out: nothing where the read fails, or the wrong thing anywhere."""
        old, helps = self.selectors(key), False
        for page in self.pages:
            cards = (self.cards(page, key) or ()) if key in kinds.PARENTS else ()
            got = by_selectors(page, key, [selector], cards, old)
            truth = self._truth(page, key)
            if page.kind == "worked":
                if got.right and truth and not self._agrees(page, key, got.els, truth):
                    return ELSE
            elif got.right and (not truth or agrees(key, got.els, truth)):
                helps = True
            elif not got.nothing and self.looked(page, key):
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
        failing = [p for p in self.pages if p.kind != "worked" and self.looked(p, key)]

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
        if self._blind(page, key, [value]) or not self.looked(page, key):
            return None, 0, ""
        truth, alone = self._truth(page, key), self.read(page, key, [value])
        if page.kind != "worked":
            now = self.now(page, key)
            if now.right and self._unread(page, key, now.els, self.current.get(key, ())):
                now = Read(now.els, now.count, MORE)
            truth = truth or (now.els if now.right else [])
            if alone.nothing and (page.cut or (now.right and value.get("recipes"))):
                return None, 0, ""
            if alone.right and (else_ := self._else(page, key, alone.els, truth, value)):
                return False, alone.count, else_
            # Still found there without it: nothing to learn, as long as it does no harm.
            return None if alone.right and now.right else alone.right, alone.count, alone.wrong
        if not truth:
            return None, 0, ""
        after = self._after(key, value)
        got = self.read(page, key, [value, *after]) if after else alone
        same = got.right and self._agrees(page, key, got.els, truth)
        return same, got.count, "" if same else ELSE

    def _agrees(self, page: Page, key: str, els: Sequence[Tag], truth: Sequence[Tag]) -> bool:
        """Whether it finds on a page that worked what was read there, or with it the results its like found
        (two places find a people search's cards, each its own part of them)."""
        if agrees(key, els, truth):
            return True
        alike = [el for k in kinds.alike(key) for el in page.truth(k)]
        return bool(alike) and agrees(key, els, list({id(el): el for el in (*truth, *alike)}.values()))

    def _facts(self, key: str) -> dict[str, Fact]:
        """What each label's value looked like on the pages the facts were read on."""
        out: dict[str, Fact] = {}
        for page in self.pages:
            truth = self._truth(page, key)
            for label, value in zip(truth[::2], truth[1::2], strict=False):
                got, name = Fact.of(value), recipe.label_of(label, labels_of(key))
                out[name] = out[name].common(got) if name in out else got
        return out

    def _else(self, page: Page, key: str, els: Sequence[Tag], truth: Sequence[Tag], value: Value) -> str:
        """Why what a value found where the read failed is not what the place finds ("": it is)."""
        if (truth and not agrees(key, els, truth)) or self.another(page, key, els):
            return ELSE
        checks: tuple[Callable[[], str], ...] = (
            lambda: TOO_LITTLE if self._too_little(page, key, els, value) else "",
            lambda: self._other_link(key, els),
            lambda: self._other_line(page, key, els),
            lambda: MORE if self._unread(page, key, els, [value]) else "",
            lambda: OTHER_FACTS if self._mixed_up(key, els) else "",
        )
        return next(filter(None, (check() for check in checks)), "")

    def _too_little(self, page: Page, key: str, els: Sequence[Tag], value: Value) -> bool:
        """Whether a part of the page is a small one of what the place found where the read worked: far less
        in it, and the rest standing elsewhere in the page's own column. A short page (a search with one
        result, a job ad of a few lines) has no rest; nor is it too little when the same value finds enough on
        another page the read failed on."""
        if kinds.kind_of(key) != "region" or not self._small(key, els):
            return False
        for p in self.pages:
            if p.kind != "worked" and p is not page:
                got = self.read(p, key, [value])
                if got.right and not self._small(key, got.els):
                    return False
        usual = [
            tell.words_outside(p, truth)
            for p in self.pages
            if p.kind == "worked" and (truth := self._truth(p, key))
        ]
        held = max(len(norm(el).split()) for el in els)
        return tell.words_outside(page, els) > max(held, *usual)

    def _small(self, key: str, els: Sequence[Tag]) -> bool:
        """Whether a part of the page holds far less than the place did where the read worked: none of the
        words of LinkedIn's it had on every page and not half as much, or, with none to tell, hardly any."""
        read = [
            part
            for p in self.pages
            if p.kind == "worked" and (part := outermost(key, self._truth(p, key))[:1])
        ]
        if not read:
            return False
        most = max(len(norm(el).split()) for el in els)
        least = min(len(norm(part[0]).split()) for part in read)
        said = set[str].intersection(
            *({t for el in part[0].find_all(True) if table.phrase(t := norm(el))} for part in read)
        )
        if said:
            held = {norm(d) for el in els for d in (el, *el.find_all(True))}
            return not said & held and 2 * most < least
        return 5 * most < least

    def _other_link(self, key: str, els: Sequence[Tag]) -> str:
        """Why what was found is not what holds the place's links: a line of a result taken for the result it
        is in, or an employer's link for the job's ("": it is; a link LinkedIn took away is no other one)."""
        want = self._linked(key)
        if kinds.kind_of(key) == "card":
            return "" if all(recipe.holds_link(el, kind) for kind in want for el in els) else NO_LINK
        others = [kind for kind in recipe.LINKS if kind not in want]
        for el in els if want else ():
            if not any(recipe.links_to(el, k) for k in want) and any(recipe.links_to(el, k) for k in others):
                return OTHER_LINK
        return ""

    def _other_line(self, page: Page, key: str, els: Sequence[Tag]) -> str:
        """Why a line found is not the one the place finds: another of its result's, or a badge of LinkedIn's
        ("": it is)."""
        if self._another_line(page, key, els):
            return OTHER_LINE
        mine, now = self._looks(key), [tell.looks(el) for el in els]
        return ONLY_WORDS if kinds.kind_of(key) in kinds.MOST_WORDS and tell.only_linkedins(mine, now) else ""

    def _another_line(self, page: Page, key: str, els: Sequence[Tag]) -> bool:
        """Whether a line of each result is another of its lines (its town for its company): it holds a link
        that only that other one had where the read worked, or none, where each result still shows the
        place's own link in words elsewhere; or it looks as the other one's lines did (a town's comma)."""
        group = kinds.PARENTS.get(key)
        if not group or not any(self._truth(p, key) for p in self.pages if p.kind == "worked"):
            return False
        mine = self._linked(key)
        theirs = {kind for k, g in kinds.PARENTS.items() if g == group for kind in self._linked(k)}
        inside = {id(d) for el in els for d in (el, *el.find_all(True))}
        held = [d for el in els for d in (el, *el.find_all(True)) if d.name == "a"]
        if any(recipe.links_to(a, kind) for kind in theirs.difference(mine) for a in held):
            return True
        if kinds.kind_of(key) in kinds.MOST_WORDS:
            cards = [
                (el, next((c for c in self.cards(page, key) or () if c in el.parents), None)) for el in els
            ]
            beside = [tell.lines_beside(el, card) for el, card in cards if card is not None]
            now = [tell.looks(el) for el in els]
            others = [k for k, g in kinds.PARENTS.items() if g == group and k != key]
            if any(tell.another_place(self._looks(key), self._looks(k), now, beside) for k in others):
                return True
        elsewhere = [a for a in page.main_links() if id(a) not in inside and norm(a)]
        return any(
            not any(recipe.links_to(el, kind) for el in els)
            and sum(recipe.links_to(a, kind) for a in elsewhere) >= len(els)
            for kind in mine
        )

    def _looks(self, key: str) -> list[frozenset[str]]:
        """How the place's lines looked where the read worked."""
        return [tell.looks(el) for p in self.pages if p.kind == "worked" for el in self._truth(p, key)]

    def _mixed_up(self, key: str, els: Sequence[Tag]) -> bool:
        """Whether a label got another's value (the next one's, say): a company size without "employees", an
        industry with it, a website that is no address."""
        if table.place(key).get("mode") != "pairs":
            return False
        known = self._facts(key)
        for label, value in zip(els[::2], els[1::2], strict=False):
            said = recipe.label_of(label, labels_of(key))
            got, mine = Fact.of(value), known.get(said)
            others = {w for name, fact in known.items() if name != said for w in fact.words}
            if mine and (not mine.words <= got.words or (mine.address and not got.address)):
                return True
            if got.words & (others - (mine.words if mine else set())):
                return True
        return False

    def _confirmed(self, key: str, mine: Value) -> int:
        """On how many pages the new part by itself finds what was read there, or on one the read failed on,
        what says the same as was read on the others (the company asked for). A page from before the change
        says nothing of a place in a list: what stood there may have moved."""
        others = [el for p in self.pages for el in self._truth(p, key)[:1]]
        old = self.selectors(key)
        moved = any(
            tell.by_position(p, mine, lambda el: not problem(key, el, old), self.cards(p, key))
            for p in self.pages
            if p.kind != "worked" and self.looked(p, key)
        )
        read = 0
        for page in self.pages:
            truth = self._truth(page, key)
            if self._blind(page, key, [mine]) or not self.looked(page, key):
                continue
            if moved and page.kind == "worked":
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
