"""The hidden figures of dictation.sort, on their way to the AI and back (1.261.8).

Go hides each number of a call or a note behind a placeholder, in the order of
the text: ⟨1⟩ ⟨2⟩ ⟨3⟩... Now and then the AI counted them itself instead of
copying them, and after the first one it left out every amount in the notes was
a wrong one, with nothing to show it. So the AI gets codes in no order instead,
⟨r4⟩ ⟨b8⟩ ⟨j2⟩, made just before asking; in its answer each is Go's placeholder
again. A code nobody gave comes back as ⟨0⟩, a number no text has: Go refuses it.

The second look (Fit): a figure's line in the notes shares a word with what was
said round that figure. Measured on made-up calls, 9 of 10 figures and more did
in the good answers (all but one of 316), 1 of 4 in the two that counted. The
words are compared here and never logged."""

from __future__ import annotations

import hashlib
import re
from collections.abc import Iterator
from dataclasses import dataclass
from itertools import product

# A code is a letter and digits, none that is taken for another (l and 1, o and 0, s and 5), for a
# unit (k, m) or for "times" (x). The prompts' examples, ⟨a0⟩ and ⟨a9⟩, are codes no text gets.
LETTERS = "bfjnrtvz"
DIGITS = "23456789"

_PLACEHOLDER = re.compile(r"⟨([0-9]{1,3})⟩")
# A code as the AI may write it: < > and the brackets of a Chinese text do for ⟨ ⟩, as does the first
# one the wrong way round (⟩r4⟩); capitals and spaces are no harm. Digits alone are an AI's that counts.
_CODE = re.compile(
    r"[⟨⟩<\u2039\u2329\u3008\u300a\uff1c]\s*+([A-Za-z]*+\s*+[0-9][A-Za-z0-9]*+)"
    r"\s*+[⟩>\u203a\u232a\u3009\u300b\uff1e]"
)
# Whatever else stands in ⟨ ⟩: a code the AI was not sure of (⟨j?⟩) or made up.
_NO_CODE = re.compile(r"⟨(?![0-9]{1,3}⟩)[^⟨⟩]*⟩")
# One that lost its brackets ("RM r4k"): never guessed.
_BARE = re.compile(r"(?<![a-z0-9])([a-z][0-9]{1,4})(?=(?:[kKmM]|[ap]m|st|nd|rd|th)?(?![A-Za-z0-9]))")

ENOUGH = 6  # fewer figures say nothing about an answer
GOOD, BAD = 0.8, 0.6  # the share beside their words: below, the AI is asked again; no better, not used

# Characters to each side of a figure, in what was said and in the notes: wider was no kinder to the
# good answers measured, and let more of the spoiled ones through.
SAID_AROUND, NOTED_AROUND = 60, 50
_FIVE = 5  # "increment" and "increased" are one word: the first letters are compared
_CHINESE = r"\u3400-\u9fff"
_WORD = re.compile(rf"[^\W\d_{_CHINESE}]{{3,}}")
# Chinese has no spaces between words: two characters side by side are compared, without those
# that say nothing. Two spaces after each make a character reach as far as three letters do.
_PARTICLES = "的了是在有和也就都我你他她它们們这這那吗嗎呢吧啊"
_PAIR = re.compile(rf"(?=(?![{_PARTICLES}])([{_CHINESE}])  (?![{_PARTICLES}])([{_CHINESE}]))")
_SMALL_WORDS = (
    "the and for that this with was were have has had not but from they them their she her his him you",
    "your are can will would says said candidate recruiter now one two all per about what which who when",
    "also then than just only after before out off into there here been being more most very okay yes yeah",
    "yang dan untuk dengan dari pada itu ini saya dia kami kita mereka awak ada tak tidak bukan boleh nak",
    "akan sudah dah juga pun lah jadi tapi kalau sebab macam lagi saja dalam",
)
_SMALL = {word[:_FIVE] for line in _SMALL_WORDS for word in line.split()}


@dataclass(frozen=True)
class Fit:
    """How the figures of an answer stand to what was said."""

    figures: int  # in the notes
    lost: int  # codes nobody gave, or without their brackets
    compared: int  # figures whose line has a word that was said at all
    beside: int  # of these, the ones beside words they were said with

    @property
    def share(self) -> float:
        return self.beside / self.compared if self.compared else 1.0

    @property
    def doubtful(self) -> bool:
        """The AI is asked once more."""
        return self.lost > 0 or (self.compared >= ENOUGH and self.share < GOOD)

    @property
    def wrong(self) -> bool:
        """The notes are not used."""
        return self.lost > 0 or (self.compared >= ENOUGH and self.share <= BAD)

    def better_than(self, other: Fit) -> bool:
        """The better of two answers to one text. An answer with less than half of the other's figures
        left most of the notes out: it is not."""
        if 2 * self.figures < other.figures:
            return False
        return (not self.lost, self.share) > (not other.lost, other.share)


class Hidden:
    """The figures of one text: `text` is what the AI is asked with, each placeholder a code."""

    def __init__(self, said: str) -> None:
        numbers = sorted({int(n) for n in _PLACEHOLDER.findall(said)})
        code_of = dict(zip(numbers, codes(len(numbers)), strict=True))
        self._number_of = {code: number for number, code in code_of.items()}
        self.text = _PLACEHOLDER.sub(lambda m: f"⟨{code_of[int(m[1])]}⟩", said)
        spaced = _spaced(said)
        self._said = _words(spaced)
        self._round: dict[int, set[str]] = {}
        for number, words in _figures(spaced, SAID_AROUND):
            self._round.setdefault(number, set()).update(words)

    def back(self, answer: str) -> str:
        """The AI's text with Go's placeholders in place of the codes; brackets of the text's own stay."""
        found = _CODE.sub(lambda m: f"⟨{self._number_of.get(''.join(m[1].split()).lower(), 0)}⟩", answer)
        return _NO_CODE.sub(lambda m: m[0] if m[0] in self.text else "⟨0⟩", found)

    def fit(self, notes: str) -> Fit:
        """How the figures of the AI's notes (placeholders again) stand to what was said."""
        figures = compared = beside = 0
        lost = sum(m[1] in self._number_of for m in _BARE.finditer(notes))
        for line in notes.splitlines():
            for number, words in _figures(_spaced(line), NOTED_AROUND):
                figures += 1
                lost += number == 0
                compared += bool(words & self._said)
                beside += bool(words & self._round.get(number, set()))
        return Fit(figures=figures, lost=lost, compared=compared, beside=beside)


def codes(figures: int) -> list[str]:
    """So many codes, always the same ones, in no order and all of one length. The letter is a check on
    the digits: a code with a character wrong, missing or too many is nobody's, never another figure's."""
    digits = next(n for n in (1, 2, 3, 4) if len(DIGITS) ** n >= figures)
    every = (
        LETTERS[sum(map(int, more)) % len(LETTERS)] + "".join(more) for more in product(DIGITS, repeat=digits)
    )
    return sorted(every, key=lambda code: hashlib.sha224(code.encode()).digest())[:figures]


def _spaced(text: str) -> str:
    return re.sub(rf"[{_CHINESE}]", r"\g<0>  ", text)


def _words(text: str) -> set[str]:
    """What a spaced text says, in words cut to their first letters, the small ones left out."""
    said = {word[:_FIVE] for word in _WORD.findall(text.lower())} - _SMALL
    return said | {first + second for first, second in _PAIR.findall(text)}


def _figures(text: str, around: int) -> Iterator[tuple[int, set[str]]]:
    """Each figure of a spaced text with the words round it."""
    for m in _PLACEHOLDER.finditer(text):
        before, after = text[max(0, m.start() - around) : m.start()], text[m.end() : m.end() + around]
        yield int(m[1]), _words(before) | _words(after)
