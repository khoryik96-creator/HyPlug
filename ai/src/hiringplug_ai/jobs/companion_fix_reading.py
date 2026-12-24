"""The page samples as the companion reads them now (1.264.0): what each place's values in use find on every
page, each result's own places in it, what was read where the read worked, and so which places are gone. A
fixed place's new value takes over for the next ones. companion_fix_score tries the candidates with it."""

from __future__ import annotations

from collections.abc import Iterable, Sequence

from bs4 import Tag

from . import companion_fix_kinds as kinds
from . import companion_fix_recipe as recipe
from . import companion_fix_table as table
from .companion_fix_expect import (
    ELSE,
    Read,
    Value,
    asked,
    names_another,
    problem,
    read_value,
)
from .companion_fix_page import Page

OUTSIDE = "it found it outside the part of the page it is looked for in"


class Reading:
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
            return got.right and not self._unread(page, key, got.els, values)
        old = self.selectors(key)
        if any(not problem(key, el, old) for el in page.select(old) or ()):
            return True
        return None if page.cut and got.nothing else False

    def _unread(self, page: Page, key: str, found: Sequence[Tag], values: Iterable[Value]) -> bool:
        """Whether a page the read failed on shows more results than the place (or its like) finds there: more
        links to what each result linked to where it worked, outside those found, than there are of them, and
        than usually stand elsewhere (the ad open beside a search, companies LinkedIn suggests below one)."""
        if page.kind != "failed" or kinds.kind_of(key) != "card":
            return False
        cards = self._like(page, key, found)
        return any(
            (more := self._elsewhere(page, key, cards, kind)) > len(cards)
            and more > self._usual(page, key, kind, values)
            for kind in self._linked(key)
        )

    def _like(self, page: Page, key: str, found: Sequence[Tag]) -> list[Tag]:
        """The results found, with those its like found there."""
        return [*found, *(el for k in kinds.alike(key) for el in (self.now(page, k).els or page.seen(k)))]

    def _elsewhere(self, page: Page, key: str, cards: Sequence[Tag], kind: str) -> int:
        """How many links of a kind stand outside the results: in the list they are in, when the place has one
        that is found there, else in the page's own column."""
        into = {id(p) for card in cards for p in (card, *card.find_all(True))}
        links = [a for a in page.main_links() if id(a) not in into and recipe.links_to(a, kind)]
        scope = str(table.place(key).get("scope") or "")
        lists = self.now(page, scope) if scope in self.current else Read()
        if lists.right:
            links = [a for a in links if any(p is box for p in a.parents for box in lists.els)]
        return len(links)

    def _usual(self, page: Page, key: str, kind: str, values: Iterable[Value]) -> int:
        """How many such links stand outside the results where the read worked, or where the same values find
        most of a page's it failed on."""
        most = 0
        for p in self.pages:
            if p.kind == "worked" and (truth := self._truth(p, key)):
                cards = [*truth, *(el for k in kinds.alike(key) for el in p.truth(k))]
                most = max(most, self._elsewhere(p, key, cards, kind))
            elif p.kind == "failed" and p is not page and (got := self.read(p, key, values)).right:
                cards = self._like(p, key, got.els)
                if (more := self._elsewhere(p, key, cards, kind)) < len(cards):
                    most = max(most, more)
        return most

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

    def _truth(self, page: Page, key: str) -> list[Tag]:
        """What was read on the page: as its sample says, else (where it worked) as the values in use read."""
        if page.truth(key) or page.kind != "worked":
            return page.truth(key)
        now = self.read(page, key, self.current.get(key, ()))
        return now.els if now.right else []
