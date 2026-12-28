"""The names said on a call, written as HyPlug spells them. The page a call is
recorded on knows who may be spoken of: the candidate, their employers, the
client (names_list.py). A reader of sound writes a name it has never seen as
words that look right, "new rule ain" for Nurul Ain. Where its words sound
like a name (names_alike.py), the English model is asked how likely each of
the two is for that very moment of sound (second_look.py), and the name is
written unless it is much less likely.

A name said among Malay words the English reader writes as anything at all:
so names are looked for in the Malaysian reader's words too, and where that
one has much the same, more is allowed. Where the English one wrote nothing at
all (it leaves out many a sentence that is mostly Malay), the other's words
say it alone, if they are nearly the name. The name goes into the words of
both, and is one word to mixed.py, which puts them together. Malay words are
never lost for a name, nor an amount or a "not" that is as likely."""

from __future__ import annotations

import logging
import re
import traceback
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, replace

import numpy as np

from .figures import NUMBERS
from .mixed import not_english
from .mixed_numbers import amount_in
from .mixed_words import Word, shared, text_of
from .names_alike import Sounds, alike, aloud, plain
from .names_list import known, listened_for

log = logging.getLogger(__name__)

# So alike (names_alike.py), words may be a name. Under it come those that only
# look like one ("in travel", Intel), and of a short name's under more than that.
ALIKE, SHORT, ALIKE_SHORT = 0.65, 6, 0.72
# How much less likely than what was written (the log of it) a name may be, by
# its letters: a short one sounds like many a word. Measured on real and
# made-up calls, with names not said on them that sound like those that were:
# the nearest wrong one of ten letters or more was 23 less likely, of seven 15.
ALLOWED = ((4, 3.0), (6, 6.0), (9, 14.0))
ALLOWED_LONGER = 20.0
# So many times that where the Malaysian reader's words are alike by so much:
# two readers do not mishear one name the same way by chance.
TOO, HEARD_TOO = 2.0, 0.9
# And no more than this where both wrote the same everyday words or place,
# "Malay" or "Hong Kong", for one such word that may be a short name, "sing",
# and for the rest of a name of which only a part was written.
NEARLY = 3.0
CLOSE = 0.6  # so like the name, some of a moment's words are all of it: "Suba" of "or Suba"
PLACES = 4  # looked at for one name in a stretch of speech: those most like it
WORDS_MORE = 2  # so many words more than it has, a name is written as: "new rule ain"
EDGE_SECONDS = 0.05  # a word whose middle is this far outside a moment is still of it
_OWN = re.compile(r"^['\u2019]s")
_NOT = re.compile(r"not|never|cannot|[a-z]+n't")

Likelier = Callable[[range, str], float]


@dataclass(frozen=True)
class Name:
    text: str

    @property
    def letters(self) -> str:
        return plain(self.text)

    @property
    def long(self) -> int:
        return len(_joined(self.letters))

    @property
    def own_s(self) -> bool:
        """Whether its last "'s" is its own: McDonald's."""
        return _OWN.fullmatch(self.text[-2:]) is not None

    @property
    def allowed(self) -> float:
        return next((much for letters, much in ALLOWED if self.long <= letters), ALLOWED_LONGER)


class Names:
    """The names that may be said on a call, ready to be found."""

    def __init__(self, names: Iterable[str]) -> None:
        self.all = [Name(said) for said in listened_for(names)]
        self._sounds = Sounds([name.text for name in self.all])
        self._words = np.array([len(name.letters.split()) for name in self.all], np.int16)
        self._alike = np.array([ALIKE_SHORT if name.long <= SHORT else ALIKE for name in self.all])

    def among(self, words: Sequence[Word]) -> list[tuple[Name, range, float]]:
        """The runs of words that sound like a name, and how much. None has a
        figure in it, nor Chinese: it has no letters to tell it from the name."""
        texts = [_parted(w.text)[0] for w in words]
        may = [plain(text) != "" and not re.search(r"\d", text) for text in texts]
        longest = int(self._words.max(initial=0)) + WORDS_MORE
        runs = [
            range(i, j)
            for i in range(len(words) if self.all else 0)
            for j in range(i + 1, min(len(words), i + longest) + 1)
            if all(may[i:j])
        ]
        if not runs:
            return []
        many, heard = np.array([len(run) for run in runs]), self._words[:, None]
        fits = (np.maximum(heard - 1, 1) <= many) & (many <= heard + WORDS_MORE)
        heard_there = Sounds([" ".join(texts[r.start : r.stop]) for r in runs])
        near = self._sounds.near(heard_there, np.where(fits, self._alike[:, None], np.inf))
        return [(self.all[n], runs[m], much) for n, m, much in near]


@dataclass(frozen=True)
class _Place:
    """A moment a name may have been said: which words of the two readers it
    would stand for, and how much they sound like it."""

    name: Name
    said: range  # none: the English reader was silent
    other: range
    alike: float  # the words of the reader it was found by
    too: float  # the Malaysian reader's

    def meets(self, place: _Place) -> bool:
        return _meet(self.said, place.said) or _meet(self.other, place.other)


def with_names(
    said: Sequence[Word], other: Sequence[Word], names: Names, likelier: Likelier
) -> tuple[list[Word], list[Word]]:
    """The words of the English reader and of the Malaysian one, with the
    names in them. Should looking for those break, the words as they were
    heard: they are worth more, and a reader that breaks is turned off."""
    try:
        chosen = _found(said, other, names, likelier)
    except Exception as error:  # noqa: BLE001 # whatever it is; its text may hold a name, so it is not logged
        where = traceback.extract_tb(error.__traceback__)[-1]
        log.warning("names not looked for: %s in %s, %s", type(error).__name__, where.name, where.lineno)
        chosen = []
    mine = list(said)
    for place in sorted(chosen, key=lambda place: -place.said.start):
        if place.said:
            when = _time(said, place.said)
            mine[place.said.start : place.said.stop] = _written(place.name, when, said[place.said.stop - 1])
    return mine, _with_theirs(said, other, chosen)


def _with_theirs(said: Sequence[Word], other: Sequence[Word], chosen: Sequence[_Place]) -> list[Word]:
    """The Malaysian reader's words with the names in them. Each has the time
    the English one heard it at, but between the words beside it here: mixed.py
    puts what both wrote in the order of its times, and no word is to come
    inside a name."""
    runs = [(_beside(place, chosen), place) for place in chosen]
    words: list[Word] = []
    done = 0
    for run, place in sorted(runs, key=lambda r: (r[0].start, r[0].stop, r[1].said.start)):
        words += other[done : run.start]
        done = run.stop
        begins, ends = _time(said, place.said) if place.said else _time(other, run)
        after = words[-1].middle if words else -np.inf
        before = other[done].middle if done < len(other) else np.inf
        when = min(max(begins, after), before), max(min(ends, before), after)
        words += _written(place.name, when, other[done - 1] if run else None)
    return [*words, *other[done:]]


def _beside(place: _Place, chosen: Iterable[_Place]) -> range:
    """The Malaysian reader's words a name stands for. It has none where that
    one was silent: then where it goes, on its side of the names beside it."""
    run = place.other
    for name in chosen:
        if not run and name.other and name.other.start <= run.start <= name.other.stop:
            side = name.other.start if place.said.start < name.said.start else name.other.stop
            run = range(side, side)
    return run


def _found(said: Sequence[Word], other: Sequence[Word], names: Names, likelier: Likelier) -> list[_Place]:
    """The places where a name is written."""
    judged = [
        (place, _gain(place, said, likelier), _allowed(place, said, other))
        for place in _places(said, other, names)
    ]
    return _chosen([(place, gain, gain + much) for place, gain, much in judged if gain >= -much])


def _chosen(judged: Iterable[tuple[_Place, float, float]]) -> list[_Place]:
    """Of the places that share a word, one: for a name where it is written
    already, or likeliest, of two names the one with most to spare, but
    "Nurul Ain" before "Nurul"."""
    best: list[tuple[_Place, float]] = []
    for place, _, spare in sorted(judged, key=lambda j: (j[2] < np.inf, -j[1], -j[0].alike - j[0].too)):
        if not any(b.name is place.name and b.meets(place) for b, _ in best):
            best.append((place, spare))

    def first(this: tuple[_Place, float]) -> tuple[float, int]:
        place, whole = this[0], f" {this[0].name.letters} "
        parts = [spare for b, spare in best if b.meets(place) and f" {b.name.letters} " in whole]
        return -max(parts, default=this[1]), -len(whole)

    chosen: list[_Place] = []
    for place, _ in sorted(best, key=first):
        if not any(place.meets(c) for c in chosen):
            chosen.append(place)
    return chosen


def _places(said: Sequence[Word], other: Sequence[Word], names: Names) -> list[_Place]:
    """Where a name may have been said, by the words of either reader: for
    each name the few most like it."""
    theirs, odd = names.among(other), not_english(other)
    found = []
    for name, run, much in names.among(said):
        there = _at(other, *_time(said, run), 0.0)
        heard = [(m, r) for n, r, m in theirs if n is name and _meet(r, there)]
        if not heard and any(odd[there.start : there.stop]):
            continue  # "nak tunang" there, and not Penang for "not too nang"
        too, run_there = max(heard, key=lambda h: h[0], default=(0.0, there))
        found.append(_Place(name, run, run_there, much, too))
    for name, run, much in theirs:
        if there := _at(said, *_time(other, run), EDGE_SECONDS):
            found.append(_Place(name, _closest(name, said, there), run, much, much))
        elif much >= HEARD_TOO and _alone(name, other[run.start : run.stop], said):
            found.append(_Place(name, there, run, much, much))
    few: dict[_Place, None] = {}
    asked: dict[str, int] = {}
    for place in sorted(found, key=lambda place: -place.alike):
        if place in few:
            continue
        if place.said and not _is(place.name, said[place.said.start : place.said.stop]):
            asked[place.name.text] = asked.get(place.name.text, 0) + 1
            if asked[place.name.text] > PLACES:
                continue
        few[place] = None
    return list(few)


def _alone(name: Name, heard: Sequence[Word], said: Sequence[Word]) -> bool:
    """Whether the Malaysian reader's words, nearly the name, say it by
    themselves: the English one was silent, and they are not an everyday word,
    "saline" for Salina ("contoh logistic" is Contoh Logistik)."""
    if any(shared(w, v) > 0 for w in said for v in heard):
        return False
    return " " in name.letters or not _another(name, heard)


def _closest(name: Name, words: Sequence[Word], run: range) -> range:
    """A moment's words without those at its ends that are not of the name."""

    def like(run: range) -> float:
        return alike(name.text, _parted(text_of(words[run.start : run.stop]))[0])

    whole = run
    while len(run) > 1:
        less = max(range(run.start + 1, run.stop), range(run.start, run.stop - 1), key=like)
        if like(less) <= like(run):
            break
        run = less
    return run if like(run) >= CLOSE else whole


def _gain(place: _Place, said: Sequence[Word], likelier: Likelier) -> float:
    """How much likelier the name is than what was written there (nothing: as likely)."""
    run = said[place.said.start : place.said.stop]
    if not run or _is(place.name, run):
        return 0.0
    if all(w.key in NUMBERS for w in run):
        return -np.inf
    parts = range(run[0].parts.start, run[-1].parts.stop)
    return likelier(parts, aloud(place.name.text) + _end(place.name, run[-1]))


def _allowed(place: _Place, said: Sequence[Word], other: Sequence[Word]) -> float:
    """How much less likely it may be; what is written so already, however much."""
    name, run = place.name, said[place.said.start : place.said.stop]
    heard = other[place.other.start : place.other.stop]
    if _is(name, run or heard):
        return np.inf
    if not run:
        return name.allowed * place.too
    if any(_NOT.fullmatch(w.key) for w in run) or amount_in([*run, *said[place.said.stop :][:1]]):
        return 0.0
    in_part = _in_part(name, run, heard)
    as_known = place.too > 0 and _another(name, heard)
    if place.too >= HEARD_TOO and not (in_part or as_known):
        return name.allowed * TOO
    if as_known:  # "Hong Leong" for "Holy Hong" of "Holy Hong Kong", where the other wrote "Hong Kong"
        there = _at(said, *_time(other, place.other), EDGE_SECONDS)
        both = said[min(place.said.start, there.start) : max(place.said.stop, there.stop)]
        as_known = set(plain(text_of(heard)).split()) <= set(plain(text_of(both)).split())
    if in_part or as_known or (len(run) == 1 and name.long <= SHORT and known(plain(text_of(run)))):
        return min(name.allowed, NEARLY)
    return name.allowed


def _in_part(name: Name, run: Sequence[Word], heard: Sequence[Word]) -> bool:
    """Whether a part of the name is written there letter for letter, with
    nothing or everyday words for the rest of it, and neither reader wrote what
    sounds like that: "Dana is based in Ipoh" does not say Dana Lim."""
    rest, there = _rest(name, run)
    if rest == name.letters or (there and not known(there)) or alike(rest, there) >= ALIKE:
        return False
    rest, there = _rest(name, heard)
    return rest == name.letters or (rest != "" and alike(rest, there) < ALIKE)


def _rest(name: Name, words: Sequence[Word]) -> tuple[str, str]:
    """What the name and the words have but for those both begin or end with."""
    mine, theirs = name.letters.split(), plain(_parted(text_of(words))[0]).split()
    for _ in range(2):  # from the front, then from the back
        while mine and theirs and mine[0] == theirs[0]:
            mine, theirs = mine[1:], theirs[1:]
        mine, theirs = mine[::-1], theirs[::-1]
    return " ".join(mine), " ".join(theirs)


def _another(name: Name, words: Sequence[Word]) -> bool:
    """Whether words are everyday ones or a place, and not the name's own letters."""
    letters = plain(text_of(words))
    return _joined(letters) != _joined(name.letters) and known(letters)


def _written(name: Name, when: tuple[float, float], last: Word | None) -> list[Word]:
    """The name as words of that moment, with the marks of the last word it stands for."""
    end = _end(name, last) if last else ""
    texts, (begins, ends) = name.text.split(), when
    share = (ends - begins) / sum(map(len, texts))
    words = []
    for text in texts:
        words.append(Word(text, begins, begins + share * len(text), 0.0, name=True))
        begins += share * len(text)
    return [*words[:-1], replace(words[-1], text=words[-1].text + end)]


def _joined(text: str) -> str:
    """As one word: "blue water" is Bluewater."""
    return text.replace(" ", "")


def _parted(word: str) -> tuple[str, str]:
    """A word, and what a name that stands for it keeps of it: its marks, and "'s"."""
    bare = re.sub(r"(?:['\u2019]s)?\W*$", "", word)
    return bare, word[len(bare) :]


def _end(name: Name, last: Word) -> str:
    """What the name keeps of the last word it stands for: no second "'s"."""
    end = _parted(last.text)[1]
    return _OWN.sub("", end) if name.own_s else end


def _is(name: Name, words: Sequence[Word]) -> bool:
    """Whether words are the name itself, letter for letter."""
    text = text_of(words)
    return plain(text if name.own_s else _parted(text)[0]) == name.letters


def _at(words: Sequence[Word], begins: float, ends: float, edge: float) -> range:
    """The words of a moment; none: where they would stand."""
    found = [n for n, w in enumerate(words) if begins - edge <= w.middle <= ends + edge]
    before = sum(w.middle < begins for w in words)
    return range(found[0], found[-1] + 1) if found else range(before, before)


def _time(words: Sequence[Word], run: range) -> tuple[float, float]:
    return words[run.start].start, words[run.stop - 1].end


def _meet(a: range, b: range) -> bool:
    return max(a.start, b.start) < min(a.stop, b.stop)
