"""One candidate for a broken place (1.264.0): whether the companion would take it at all, how likely it is to
outlive LinkedIn's next change, and how it did on the page samples (companion_fix_score.py tries it)."""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from bs4 import Tag

from . import companion_fix_recipe as recipe
from . import companion_fix_table as table
from .companion_fix_expect import Value
from .companion_fix_page import norm, readable, real

HIGH, MEDIUM = "high", "medium"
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
        score += 6 * any({"text", "textStarts", "label"} & set(s) for s in steps) - len(steps)
        score -= 3 * sum(s.get("nth", 0) not in (0, -1) for s in steps)
    sels = [
        *value.get("selectors", ()),
        *(s for r in value.get("recipes", ()) for s in recipe.selectors_in(r)),
    ]
    for s in sels:
        score += 5 * bool(STABLE.search(s)) - 15 * generated(s)
        score -= 3 * s.count(":nth-") + len(re.findall(r"[ >+~]+", re.sub(r"\[[^\]]*\]", "", s).strip()))
    return score / max(1, len(value.get("recipes", ())) or len(sels))


def labels_of(key: str) -> list[str]:
    """The labels a pairs place reads."""
    labels: list[str] = table.place(key).get("expect", {}).get("labels", {}).get("set", [])
    return labels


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
