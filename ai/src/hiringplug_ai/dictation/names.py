"""The names said on a call, written as HyPlug spells them. The page a call is
recorded on knows who may be spoken of: the candidate, their employers, the
client. A reader of sound writes a name it has never seen as words that look
right ("new rule line" for Nurul Ain). Where its words sound like a name on
the list (names_alike.py), the English model is asked how likely each of the
two is for that very moment of sound (second_look.py), and the name is
written unless it is much less likely.

The English reader writes a name said among Malay words as anything at all,
so names are looked for in the Malaysian reader's words too, and put into
both: whichever of the two stands there (mixed.py), the name does. A Malay
word is never lost for one, nor is an amount or a "not" the model does not
find less likely than the name."""

from __future__ import annotations

import dataclasses
import functools
import math
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass

import numpy as np

from .malay_words import surely
from .mixed_words import Word, text_of
from .names_alike import Sounds, alike, plain

# How much less likely (the log of it) than what was written a name may be, by
# its letters: a short one sounds like many a word. Measured with ALIKE.
ALLOWED = ((4, 3.0), (6, 6.0), (9, 12.0))
ALLOWED_LONGER = 16.0
PLACES = 4  # looked at for one name in a piece of the call: those most like it

Likelier = Callable[[range, str], float]


@dataclass(frozen=True)
class Name:
    text: str
    words: int
    letters: int

    @property
    def allowed(self) -> float:
        return next((much for letters, much in ALLOWED if self.letters <= letters), ALLOWED_LONGER)


class Names:
    """The names that may be said, ready to be found."""

    def __init__(self, names: Sequence[str]) -> None:
        self.list = [Name(n, len(plain(n).split()), len(plain(n).replace(" ", ""))) for n in names]
        self.sounds = Sounds([n.text for n in self.list])
        self.words = np.array([n.words for n in self.list], np.int16)


@dataclass(frozen=True)
class Place:
    """Where a name may have been said."""

    name: Name
    said: range  # the English reader's words there
    other: range  # the Malaysian one's
    alike: float
    exact: bool = False
    by_other: bool = False


TELL: list | None = None


def find(words: Sequence[Word], names: Names) -> list[tuple[Name, range, float]]:
    texts = [re.sub(r"^\W+|('s)?\W*$", "", w.text) for w in words]
    most = int(names.words.max()) + 2
    runs = [
        range(i, j)
        for i in range(len(words))
        for j in range(i + 1, min(len(words), i + most) + 1)
        if not any(c.isdigit() for t in texts[i:j] for c in t)
    ]
    if not runs:
        return []
    heard = Sounds([" ".join(texts[r.start : r.stop]) for r in runs])
    lengths = np.array([len(r) for r in runs], np.int16)
    allowed = (np.maximum(1, names.words - 1)[:, None] <= lengths) & (lengths <= names.words[:, None] + 2)
    return [(names.list[n], runs[m], much) for n, m, much in names.sounds.near(heard, allowed)]


def there(words: Sequence[Word], begins: float, ends: float, edge: float) -> range:
    found = [i for i, w in enumerate(words) if begins - edge <= w.middle <= ends + edge]
    return range(found[0], found[-1] + 1) if found else range(0)


def with_names(said: Sequence[Word], other: Sequence[Word], names: Names, likelier: Likelier, more: float = 1.0) -> tuple[list[Word], list[Word]]:
    places = []
    for name, r, much in find(said, names):
        exact = plain(text_of(said[r.start : r.stop]).replace("'s", "")) == plain(name.text)
        places.append(Place(name, r, there(other, said[r.start].start, said[r.stop - 1].end, 0.0), 9.0 if exact else much, exact))
    for name, r, much in find(other, names):
        s = there(said, other[r.start].start, other[r.stop - 1].end, 0.05)
        if s:
            exact = plain(text_of(other[r.start : r.stop]).replace("'s", "")) == plain(name.text)
            places.append(Place(name, s, r, 5.0 if exact else much, False, True))
    places.sort(key=lambda p: -p.alike)
    per: dict[str, int] = {}
    good = []
    for p in places:
        per[p.name.text] = per.get(p.name.text, 0) + 1
        if per[p.name.text] > PLACES:
            continue
        gain = math.inf if p.exact else likelier(range(said[p.said.start].parts.start, said[p.said.stop - 1].parts.stop), p.name.text + marks(said[p.said.stop - 1].text))
        if TELL is not None:
            TELL.append((round(gain, 1), round(p.alike, 2), p.by_other, p.name.text, text_of(said[p.said.start : p.said.stop]), text_of(other[p.other.start : p.other.stop])))
        if gain >= -p.name.allowed * (more if p.by_other else 1.0):
            good.append((p, gain))
    good.sort(key=lambda g: (-g[0].name.letters, -g[1]))
    a_said, a_other = list(said), list(other)
    taken: set[int] = set()
    taken2: set[int] = set()
    chosen = []
    for p, gain in good:
        if taken & set(p.said) or taken2 & set(p.other):
            continue
        taken |= set(p.said)
        taken2 |= set(p.other)
        chosen.append(p)
    for p in sorted(chosen, key=lambda p: -p.said.start):
        a_said[p.said.start : p.said.stop] = put(p.name, said[p.said.start : p.said.stop], said[p.said.start].start, said[p.said.stop - 1].end)
    for p in sorted(chosen, key=lambda p: -p.other.start):
        if p.other:
            a_other[p.other.start : p.other.stop] = put(p.name, other[p.other.start : p.other.stop], said[p.said.start].start, said[p.said.stop - 1].end)
    return a_said, a_other


def marks(text: str) -> str:
    found = re.search(r"(?:'s)?\W*$", text)
    return found[0] if found else ""


def put(name: Name, instead: Sequence[Word], begins: float, ends: float) -> list[Word]:
    words = name.text.split()
    share = (ends - begins) / sum(map(len, words))
    out = []
    for w in words:
        out.append(Word(w, begins, begins + share * len(w), 0.0, instead[0].parts if not out else range(0), True))
        begins += share * len(w)
    out[-1] = dataclasses.replace(out[-1], text=out[-1].text + marks(instead[-1].text))
    return out
