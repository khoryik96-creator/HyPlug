"""The LinkedIn companion's page locations and LinkedIn's own words, as HyPlug's server has them (1.264.0).

companion_pagelocations.json and companion_samplewords.json are copies of the server's
(backend/internal/modules/companion/, a test keeps them equal; the AI worker's image holds only its own):
each place's own selectors (FIND) or find recipes (RECIPES), what it finds (PLACES: kind, cls, mode, scope,
expect...) and the places each read looks for. Data only.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

_HERE = Path(__file__)


def _load(name: str) -> dict[str, Any]:
    got: dict[str, Any] = json.loads(_HERE.with_name(name).read_text(encoding="utf-8"))
    return got


_FILE = _load("companion_pagelocations.json")
_WORDS = _load("companion_samplewords.json")

FIND: dict[str, list[str]] = _FILE["find"]
PLACES: dict[str, dict[str, Any]] = _FILE["places"]
RECIPES: dict[str, list[dict[str, Any]]] = _FILE["recipes"]
WORDS = frozenset(_WORDS["words"]) | frozenset(_WORDS["words2"])
_ALSO = frozenset(_WORDS["months"]) | frozenset(_WORDS["nameLike"])

PHRASE = re.compile(r"[a-z0-9+'-]+(?: [a-z0-9+'-]+){0,3}")
# A sample's shape of a word taken out ("Aa·5"), and a value the read asked for ({{company}}).
SHAPE = re.compile(r"[Aa0L#]{1,4}·\d{1,3}")
ASKED = re.compile(r"\{\{(?:company|country|keywords)\}\}")
_EDGES = re.compile(r"^[\W_]+|[\W_]+$")


def place(key: str) -> dict[str, Any]:
    """What a place finds ({} for one this version does not know)."""
    return PLACES.get(key, {})


def pinned(key: str) -> bool:
    """Whether the place chooses what the companion clicks, scrolls or types in: never fixed."""
    return place(key).get("cls") == "pin"


def phrase(text: object) -> bool:
    """One to four of LinkedIn's words: all a recipe may compare text with."""
    return (
        isinstance(text, str)
        and PHRASE.fullmatch(text) is not None
        and all(w in WORDS for w in text.split(" "))
    )


def linkedins(word: str) -> bool:
    """Whether a word is LinkedIn's own, a date's or a number, not someone's (a shape or an asked value)."""
    core = _EDGES.sub("", word)
    if ASKED.fullmatch(word):
        return False
    if not core:
        return True
    if SHAPE.fullmatch(core):
        return core.startswith("0·")
    lower = core.lower()
    return lower.isdecimal() or lower in WORDS or lower in _ALSO
