"""The places the Malaysian reader of a call heard, for mixed.py, where the
English one made a number of a part of the name: "ten pennies" for "Tampines"
has no ten in it, and mixed.py would keep it. A number said beside a place
("block 10 Tampines") stays: it is not in the place's own time, and the name
sounds more like the words without it. And where the English reader was sure
of its words, or heard an amount there, they stand and not the place: "send it
to us", not Tuas."""

from __future__ import annotations

import dataclasses
import re
from collections.abc import Iterable, Sequence
from difflib import SequenceMatcher

from .figures import TEENS, UNITS
from .mixed_numbers import HEARD, NEAR_SECONDS, amount_in, figures_in
from .mixed_rude import is_rude
from .mixed_words import Word, likely, shared
from .places import SPELT, places_in

EDGE_SECONDS = 0.1  # a word whose middle is this far outside a place's time is not part of it
# The English reader's words stand when they were this likely, and the place
# this much less: of the towns said on the recordings none was, and "Pataling"
# for "Petaling" came nearest (0.15 less).
SURE, LESS = -0.05, 0.17
ALIKE = 0.85  # so much of the sound is the same: all, or all but one sound of a longer name

_IN_WORDS = {str(n): word for word, n in {**UNITS, **TEENS}.items()}
# Letters for one sound, or for two that the readers take for each other; then vowels go.
_SOUNDS = [
    (re.compile(pattern), sound)
    for pattern, sound in (
        ("ph", "f"),
        ("[cs]h|c(?=[eiy])|[jz]", "s"),
        ("x", "ks"),
        ("ng$", "n"),
        ("ck|[cqg]", "k"),
        ("m", "n"),
        ("b", "p"),
        ("d", "t"),
        ("v", "f"),
        ("[^a-z]|[aeiouhwy]", ""),
    )
]


def spelt_right(words: Sequence[Word]) -> list[Word]:
    """The Malaysian reader's words, with the places it spells its own way put right."""
    return [
        dataclasses.replace(w, text=re.sub(r"\w+", SPELT[w.key], w.text, count=1)) if w.key in SPELT else w
        for w in words
    ]


def with_places(said: Sequence[Word], other: Sequence[Word]) -> tuple[list[Word], list[Word]]:
    """said (the English reader's words) with each place other has in place of
    the words that sound like it when one is a number, and other with the
    English reader's words in place of a place where those stand."""
    said, others = list(said), {n: [w] for n, w in enumerate(other)}
    for place in places_in([w.key for w in other]):
        name = [other[n] for n in place]
        there = _in_its_time(said, name, [w for n, w in enumerate(other) if n not in place])
        if not there:
            continue
        runs = [
            range(a, b + 1)
            for m, a in enumerate(there)
            for n, b in enumerate(there[m:])
            if b - a == n  # one after another
        ]
        run = max(runs, key=lambda r: (_alike([said[i] for i in r], name), -len(r)))
        heard = [said[i] for i in run]
        number = any(figures_in([w]) for w in heard) and _alike(heard, name) >= ALIKE
        if _stands([said[i] for i in there], heard if number else [], name):
            others |= {n: [] for n in place} | {place.start: [said[i] for i in there]}
        elif number and likely(name) >= HEARD:
            said[run.start : run.stop] = name
    return said, [w for words in others.values() for w in words]


def _stands(there: Sequence[Word], number: Sequence[Word], name: Sequence[Word]) -> bool:
    """Whether what the English reader heard in the time of a place was said,
    and not the place: an amount ("two hours", not Tuas), words it was sure of,
    or a number that sounds like the place and is likelier ("ten points", not
    Tampines); but nothing rude."""
    if any(map(is_rude, there)):
        return False
    sure = likely(there) > SURE and likely(name) < likely(there) - LESS
    return sure or amount_in(there) or (len(number) > 0 and likely(name) < likely(number))


def _in_its_time(said: Sequence[Word], name: Sequence[Word], rest: Sequence[Word]) -> list[int]:
    """Which of said lie within the time of name, but for those the other
    reader has too beside it (rest): said, and no part of the name."""
    begins, ends = name[0].start - EDGE_SECONDS, name[-1].end + EDGE_SECONDS
    found = []
    for i, v in enumerate(said):
        beside = [w for w in rest if shared(v, w) > -NEAR_SECONDS]
        number = figures_in([v])
        too = any(w.key == v.key for w in beside) or (number and number <= figures_in(beside))
        if begins <= v.middle <= ends and not too:
            found.append(i)
    return found


def _alike(heard: Iterable[Word], name: Iterable[Word]) -> float:
    return SequenceMatcher(None, _sound(heard), _sound(name), autojunk=False).ratio()


def _sound(words: Iterable[Word]) -> str:
    """How words sound, roughly: their consonants."""
    sounds = ""
    for w in words:
        sound = _IN_WORDS.get(w.key, w.key)
        for pattern, written in _SOUNDS:
            sound = pattern.sub(written, sound)
        sounds += sound
    return re.sub(r"(.)\1+", r"\1", sounds)
