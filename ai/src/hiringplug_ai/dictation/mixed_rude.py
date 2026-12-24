"""A rude word (rude_words.py) only one reader of a call heard, for mixed.py:
it was most likely not said, so it is not written. What both heard was said,
and stays."""

from __future__ import annotations

import dataclasses
from collections.abc import Sequence

from .mixed_numbers import NEAR_SECONDS
from .mixed_words import Word, shared
from .rude_words import RUDE

# Where the other reader heard nothing. Left out without a mark, "I can't"
# misheard would turn "I can't do it" into "I do it"; a gap says: something is missing.
GAP = "…"


def without_rude(words: Sequence[Word], other: Sequence[Word]) -> list[Word]:
    """A reader's words, with what the other one heard at that moment in place
    of each rude word it alone heard. Nothing else is touched."""
    out: list[Word] = []
    for w in words:
        if not is_rude(w) or any(is_rude(o) and shared(o, w) > -NEAR_SECONDS for o in other):
            out.append(w)
        else:
            out += _then(w, words, other) or [dataclasses.replace(w, text=GAP)]
    return out


def is_rude(w: Word) -> bool:
    return w.key.split("'")[0] in RUDE


def _then(rude: Word, words: Sequence[Word], other: Sequence[Word]) -> list[Word]:
    """The other reader's words for that moment: not those said at another
    word's, nor one that stands beside it already."""
    beside = {w.key for w in words if w is not rude and shared(w, rude) > -NEAR_SECONDS}
    then = [
        o
        for o in other
        if shared(o, rude) > 0 and o.key not in beside and max(words, key=lambda w: shared(w, o)) is rude
    ]
    # The one that sounds like "can't": "can" would say the opposite.
    return [] if rude.key == "cunt" and any(o.key == "can" for o in then) else then
