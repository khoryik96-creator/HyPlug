"""The hidden figures of dictation.sort, on their way to the AI and back (1.261.11).

Go hides each number of a call or a note behind a placeholder, in the order of
the text: ⟨1⟩ ⟨2⟩ ⟨3⟩... Now and then the AI counted them itself instead of
copying them, and after the first one it left out every amount in the notes was
a wrong one, with nothing to show it. So the AI gets codes in no order instead,
⟨r93⟩ ⟨z45⟩ ⟨f23⟩, made just before asking; in its answer each is Go's placeholder
again. A code nobody gave comes back as ⟨0⟩, a number no text has: Go refuses it.

The second look (Fit): a figure's line in the notes shares a word with what was
said round that figure, wherever in a call it was said. Measured on made-up calls,
3 of 4 figures and more did in 138 good answers; with the same figures in another
order it was 1 answer in 28, and 1 in 170 of those with 12 figures or more. The
words are compared here and never logged.

An answer whose figures are wrong is asked for once more. A call's notes that still
have a number or two nobody gave are used all the same, "(?)" in their place
(1.291.1): the other hundred are right, and the call is there to look one up."""

from __future__ import annotations

import hashlib
import re
from collections.abc import Iterator
from dataclasses import dataclass
from itertools import product

# A code is a letter and two digits or more, none that is taken for another (l and 1, o and 0, s and
# 5), for a unit (k, m) or for "times" (x). The prompts' examples, ⟨q74⟩ and ⟨q29⟩, are codes no text gets;
# they were ⟨a0⟩ and ⟨a9⟩, and now and then an answer went on from there: ⟨a1⟩, ⟨a2⟩, ⟨a3⟩.
LETTERS = "bfjnrtvz"
DIGITS = "23456789"
# The letter checks the digits (_code), moved on so before each: a plain sum gave 26 and 62 the same one.
_ON = (0, 2, 4, 6, 3, 1, 7, 5)

_PLACEHOLDER = re.compile(r"⟨([0-9]{1,3})⟩")
# A code as the AI may write it: < > and the brackets of a Chinese text do for ⟨ ⟩, as does the first
# one the wrong way round (⟩r4⟩); capitals and spaces are no harm. Digits alone are an AI's that counts.
_CODE = re.compile(
    r"[⟨⟩<\u2039\u2329\u3008\u300a\uff1c]\s*+([A-Za-z]*+\s*+[0-9][A-Za-z0-9]*+)"
    r"\s*+[⟩>\u203a\u232a\u3009\u300b\uff1e]"
)
# Whatever else stands in ⟨ ⟩: a code the AI was not sure of (⟨j?⟩) or made up.
_NO_CODE = re.compile(r"⟨(?![0-9]{1,3}⟩)[^⟨⟩]*⟩")
# Digits outside a code's brackets that may be a code's ("RM r93k", "RM 93k"), with its letter before them.
_BARE = re.compile(
    rf"(⟨?[{LETTERS}]?)(?<![0-9.,⟨])([{DIGITS}]{{2,4}})(?![0-9]|[.,][0-9])",
    re.IGNORECASE,
)

UNCLEAR = "(?)"  # what stands in a call's notes for a number nobody gave

ENOUGH = 6  # fewer figures say nothing about an answer
FEW = 5  # one figure in so many may be wrong in an answer that is used

# Characters to each side of a figure, in what was said and in the notes: wider was no kinder to the
# good answers measured, and let more of the spoiled ones through. They end at the figure beside it,
# but not before AT_LEAST: in "basic 6,200 and transport 300" each would have the other's words too.
SAID_AROUND, NOTED_AROUND, AT_LEAST = 60, 50, 25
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

    figures: int  # in the notes, those not written as codes too
    lost: int  # codes nobody gave or not written as codes; numbers left out that had to come back
    compared: int  # figures whose line has a word that was said at all
    beside: int  # of these, the ones beside words they were said with
    instead: bool = False  # the notes take the place of the words themselves (a call is kept beside its own)

    @property
    def share(self) -> float:
        return self.beside / self.compared if self.compared else 0.0

    @property
    def astray(self) -> bool:
        """The figures are mixed up: more than one in five, and one, stand beside other words than they
        were said with (that one, as a good answer of few figures has two or three such lines)."""
        return self.compared >= ENOUGH and (self.compared - self.beside - 1) * FEW > self.compared

    @property
    def wrong(self) -> bool:
        """The AI is asked once more."""
        return self.lost > 0 or self.astray

    @property
    def refused(self) -> bool:
        """Failing that, these notes are not used. Those that take the place of the words themselves are
        not with one figure made up; a call's, which it is there to check, only when so many are that the
        others may be right by chance (the AI counted)."""
        if self.instead:
            return self.wrong
        return self.astray or (self.figures >= ENOUGH and self.lost * FEW > self.figures)

    def better_than(self, other: Fit) -> bool:
        """The better of two answers to one text. One with far fewer figures left notes out, and is not:
        asked again for the one number it had made up, the AI wrote half as much, and ten facts were gone.
        Nor is one whose figures cannot be compared at all (in another language)."""
        least = 1 / 2 if other.refused else 4 / 5
        if self.figures < least * other.figures or (other.compared and not self.compared):
            return False
        return (not self.refused, -self.lost, self.share) > (not other.refused, -other.lost, other.share)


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
        for number, words in _figures(spaced, SAID_AROUND):  # half a word at the edge is none
            self._round.setdefault(number, set()).update(words & self._said)

    def back(self, answer: str) -> str:
        """The AI's text with Go's placeholders in place of the codes; brackets of the text's own stay."""
        found = _CODE.sub(lambda m: f"⟨{self._number_of.get(''.join(m[1].split()).lower(), 0)}⟩", answer)
        return _NO_CODE.sub(lambda m: m[0] if m[0] in self.text else "⟨0⟩", found)

    def fit(self, notes: str, *, instead: bool = False, every: bool = False) -> Fit:
        """How the figures of the AI's notes (placeholders again) stand to what was said; `instead`: they
        take its place; `every`: each number has to come back, as Go wants it for a person's own notes."""
        figures = lost = compared = beside = 0
        back: set[int] = set()
        for line in map(_spaced, notes.splitlines()):
            bare = sum(self._is_code(m, spaced=True) for m in _BARE.finditer(line))
            figures, lost = figures + bare, lost + bare
            for number, words in _figures(line, NOTED_AROUND):
                figures += 1
                lost += number == 0
                compared += bool(words & self._said)
                beside += bool(words & self._round.get(number, set()))
                back.add(number)
        if every:
            lost += len(self._round.keys() - back)
        return Fit(figures, lost, compared, beside, instead=instead)

    def marked(self, notes: str) -> str:
        """The notes with a mark in place of each number nobody gave (what `fit` counts as lost)."""

        def mark(bare: re.Match[str]) -> str:
            if not self._is_code(bare):
                return bare[0]
            return UNCLEAR if self._has_its_letter(bare) else bare[1] + UNCLEAR

        return "\n".join(_BARE.sub(mark, line) for line in notes.replace("⟨0⟩", UNCLEAR).split("\n"))

    def _is_code(self, bare: re.Match[str], *, spaced: bool = False) -> bool:
        """Whether digits in the notes are a code's: its letter stands before them, or words that were
        said with its number stand round them. If not, the AI wrote a number said in words as digits."""
        number = self._number_of.get(_code(bare[2]))
        if number is None:
            return False
        before, after = bare.string[: bare.start(2)], bare.string[bare.end() :]
        if not spaced:
            before, after = _spaced(before), _spaced(after)
        words = _words(before[-NOTED_AROUND:]) | _words(after[:NOTED_AROUND])
        return self._has_its_letter(bare) or bool(words & self._round[number])

    @staticmethod
    def _has_its_letter(bare: re.Match[str]) -> bool:
        return bare[1][-1:].lower() == _code(bare[2])[0]


def codes(figures: int) -> list[str]:
    """So many codes, always the same ones, in no order and all of one length."""
    digits = next(n for n in (2, 3, 4) if len(DIGITS) ** n >= figures)
    every = ("".join(more) for more in product(DIGITS, repeat=digits))
    mixed = sorted(every, key=lambda more: hashlib.blake2b(more.encode()).digest())
    return [_code(more) for more in mixed[:figures]]


def _code(digits: str) -> str:
    """The one code with these digits. Its letter is a check on them: with a character wrong, missing
    or too many, or two digits changed over, it is nobody's, never another figure's."""
    check = 0
    for digit in digits:
        check = _ON[check] ^ DIGITS.index(digit)
    return LETTERS[check] + digits


def _spaced(text: str) -> str:
    return re.sub(rf"[{_CHINESE}]", r"\g<0>  ", text)


def _words(text: str) -> set[str]:
    """What a spaced text says, in words cut to their first letters, the small ones left out."""
    said = {word[:_FIVE] for word in _WORD.findall(text.lower())} - _SMALL
    return said | {first + second for first, second in _PAIR.findall(text)}


def _figures(text: str, around: int) -> Iterator[tuple[int, set[str]]]:
    """Each figure of a spaced text with the words round it, up to the figures beside it."""
    found = list(_PLACEHOLDER.finditer(text))
    for i, m in enumerate(found):
        start, end = max(0, m.start() - around), m.end() + around
        if i > 0:
            start = max(start, min(found[i - 1].end(), m.start() - AT_LEAST))
        if i + 1 < len(found):
            end = min(end, max(found[i + 1].start(), m.end() + AT_LEAST))
        yield int(m[1]), _words(text[start : m.start()]) | _words(text[m.end() : end])
