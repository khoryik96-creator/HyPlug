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
  them apart. The server decides again (domain_heal.go sure).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Sequence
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
    asked,
    by_selectors,
    names_another,
    outermost,
    problem,
    read_value,
    says_the_same,
)
from .companion_fix_page import MAX_LIST, Page, norm
from .companion_fix_scored import Fact, Scored, labels_of, unusable

MIXED = 4  # the best candidates tried together, when none is right on every page
TOO_LITTLE = "it found a part of the page holding far less than where the read worked"
NO_LINK = "it found a part of each result, not the result with its link"
OTHER_LINK = "it found the link to something else"
OTHER_LINE = "it found another line of each result"
MORE = "the page has more results than it found"
OUTSIDE = "it found it outside the part of the page it is looked for in"
OTHER_FACTS = "it found other facts than their labels say"


class Readings:
    """The pages as the places' values in use read them, a fixed place's new value taking over."""

    def __init__(self, pages: Sequence[Page], current: dict[str, list[Value]]) -> None:
        self.pages = pages
        self.current = current
        self._cards: dict[tuple[str, str], list[Tag]] = {}
        self._distrust()
        # Places inside one that is gone: the read never came to look for them there.
        self._hidden = {
            (page.id, key)
            for page in pages
            for key in table.PLACES
            if page.kind != "worked" and not page.looked(key) and self._in_a_gone_one(page, key)
        }

    def _distrust(self) -> None:
        """Forgets what a rescue read that does not say what the read asked for ({{company}}), as the pages it
        worked on do: another company's name, standing first on the page."""
        for page in self.pages:
            if page.kind == "rescued":
                page.found = {k: v for k, v in page.found.items() if not self.another(page, k, page.truth(k))}

    def another(self, page: Page, key: str, els: Sequence[Tag]) -> bool:
        """Whether what was found is someone else's: not the company asked for, which it said where the read
        worked and which the page names elsewhere."""
        place = table.place(key)
        if place.get("mode") != "first" or place.get("scope") or key in kinds.PARENTS:
            return False
        read = [el for p in self.pages if p.kind == "worked" for el in p.truth(key)[:1]]
        return names_another(els, asked(read), page)

    def _in_a_gone_one(self, page: Page, key: str) -> bool:
        scope = str(table.place(key).get("scope") or "")
        if not scope or scope not in self.current:
            return False
        return (page.looked(scope) and self.works(page, scope) is False) or self._in_a_gone_one(page, scope)

    def looked(self, page: Page, key: str) -> bool:
        """Whether the read looked for the place there, or would have in one that is gone."""
        return page.looked(key) or (page.id, key) in self._hidden

    def selectors(self, key: str) -> list[str]:
        return [s for v in self.current.get(key, ()) for s in v.get("selectors", ())]

    def cards(self, page: Page, key: str) -> list[Tag] | None:
        """The results a place is looked for in, as the pages read them now (None: in none, or not said)."""
        scope = str(table.place(key).get("scope") or "")
        if key not in kinds.PARENTS and scope not in self.current:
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
            if got.right and cards and v.get("selectors") and key not in kinds.PARENTS:
                inside = [el for el in got.els if any(p is c for p in el.parents for c in cards)]
                got = Read(inside, len(inside), "" if inside else OUTSIDE)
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
        got = self.read(page, key, values)
        if page.kind != "worked" and got.right and self.another(page, key, got.els):
            return Read(got.els, got.count, ELSE)
        return got

    def _blind(self, page: Page, key: str, values: Iterable[Value]) -> bool:
        """Whether the page cannot say: the values' steps start from a result, and it has none."""
        return self.cards(page, key) == [] and (
            key not in kinds.PARENTS or any(v.get("recipes") for v in values)
        )

    def works(self, page: Page, key: str) -> bool | None:
        """Whether the place is still found there; None when the page cannot say (cut, or no results)."""
        values = self.current.get(key, ())
        if self._blind(page, key, values) and any(v.get("recipes") for v in values):
            return None
        got = self.now(page, key)
        if got.right or got.wrong == ELSE:
            return got.right and not self._unread(page, key, got.els)
        old = self.selectors(key)
        if any(not problem(key, el, old) for el in page.select(old) or ()):
            return True
        return None if page.cut and got.nothing else False

    def _unread(self, page: Page, key: str, found: Sequence[Tag]) -> bool:
        """Whether a page the read failed on shows more results than the place (or its like) finds there: more
        links to what each result linked to where it worked, outside those found, than there are of them."""
        if page.kind != "failed" or kinds.kind_of(key) != "card":
            return False
        like = kinds.alike(key)
        cards = [*found, *(el for k in like for el in (self.now(page, k).els or page.seen(k)))]
        into = {id(p) for card in cards for p in (card, *card.find_all(True))}
        return any(
            len([a for a in page.main_links() if id(a) not in into and recipe.links_to(a, kind)]) > len(cards)
            for kind in self._linked(key)
        )

    def _linked(self, key: str) -> list[str]:
        """The kinds of LinkedIn page that everything the place found where the read worked is a link to."""
        read = [el for p in self.pages if p.kind == "worked" for el in self._truth(p, key)]
        said = recipe.holds_link if kinds.kind_of(key) == "card" else recipe.links_to
        return [kind for kind in recipe.LINKS if read and all(said(el, kind) for el in read)]

    def broken(self, key: str) -> bool:
        """Whether a fix should be made for the place: gone from the page asked for, or from most that fail;
        not one that the read does without on every page it worked on."""
        failing = [p for p in self.pages if p.kind != "worked" and self.looked(p, key)]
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
            if now.right and self._unread(page, key, now.els):
                now = Read(now.els, now.count, MORE)
            truth = truth or (now.els if now.right else [])
            if alone.nothing and (page.cut or (now.right and value.get("recipes"))):
                return None, 0, ""
            if alone.right and (else_ := self._else(page, key, alone.els, truth)):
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

    def _else(self, page: Page, key: str, els: Sequence[Tag], truth: Sequence[Tag]) -> str:
        """Why what a value found where the read failed is not what the place finds ("": it is)."""
        if (truth and not agrees(key, els, truth)) or self.another(page, key, els):
            return ELSE
        if kinds.kind_of(key) == "region" and self._too_little(key, els):
            return TOO_LITTLE
        if other := self._other_link(key, els):
            return other
        if self._another_line(page, key, els):
            return OTHER_LINE
        if self._unread(page, key, els):
            return MORE
        return OTHER_FACTS if self._mixed_up(key, els) else ""

    def _too_little(self, key: str, els: Sequence[Tag]) -> bool:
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

    def _another_line(self, page: Page, key: str, els: Sequence[Tag]) -> bool:
        """Whether a line of each result is another of its lines (its town for its company): it holds a link
        that only that other one had where the read worked, or none, where each result still shows the
        place's own link in words elsewhere."""
        group = kinds.PARENTS.get(key)
        if not group or not any(self._truth(p, key) for p in self.pages if p.kind == "worked"):
            return False
        mine = self._linked(key)
        theirs = {kind for k, g in kinds.PARENTS.items() if g == group for kind in self._linked(k)}
        inside = {id(d) for el in els for d in (el, *el.find_all(True))}
        held = [d for el in els for d in (el, *el.find_all(True)) if d.name == "a"]
        if any(recipe.links_to(a, kind) for kind in theirs.difference(mine) for a in held):
            return True
        elsewhere = [a for a in page.main_links() if id(a) not in inside and norm(a)]
        return any(
            not any(recipe.links_to(el, kind) for el in els)
            and sum(recipe.links_to(a, kind) for a in elsewhere) >= len(els)
            for kind in mine
        )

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
        what says the same as was read on the others (the company asked for)."""
        others = [el for p in self.pages for el in self._truth(p, key)[:1]]
        read = 0
        for page in self.pages:
            truth = self._truth(page, key)
            if self._blind(page, key, [mine]) or not self.looked(page, key):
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
