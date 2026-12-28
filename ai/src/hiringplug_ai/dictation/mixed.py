"""The Malay and Chinese words said in an English call. The fast English
reader (parakeet.py) writes them as English that looks right and means
something else ("tak pergi" as "took a peak"); the small Malaysian reader,
given the same sound, writes them as they were said, but is weaker in English
and with amounts, and silent at times. So the English reader's words stand,
and where the other wrote Malay or Chinese (malay_words.py), its words take
their place: that stretch alone, or the whole piece when much of it is not
English. Nothing is translated.

Never lost for them: a number the English reader heard, nor cut in two (the
Malay and Chinese words come in around it: mixed_numbers.py), a "not" it was
sure of, and what it heard while the other was silent. Towns have rules of
their own (mixed_places.py), and a rude word only one of the two heard is not
written (mixed_rude.py). Pure: what the two readers wrote in, the words out."""

from __future__ import annotations

import re
from collections.abc import Callable, Sequence
from difflib import SequenceMatcher

from .malay_words import chinese, maybe, surely
from .mixed_numbers import NEAR_SECONDS, as_both_heard, can_be, figures_in, numbers_in
from .mixed_places import spelt_right, with_places
from .mixed_rude import without_rude
from .mixed_words import Tokens, Word, likely, shared, text_of, whole_thousands, words_of
from .places import PLACES, places_in

# Measured on public recordings of Malaysian and Singaporean speech.
LATE_SECONDS = 0.08  # the Malaysian reader gives a word this much after the English one
CLOSE_SECONDS = 1.0  # the same word written by both began this near, at most
EDGE_SECONDS = 0.15  # a word whose middle is this far outside a stretch still goes out with it
SHARED_SECONDS = 0.05  # two words with more than this in common are one sound to both
SILENT_SECONDS = 1.0  # the Malaysian reader missed something: no pause between words is so long
MOSTLY = 0.4  # of its words Malay or Chinese: its whole reading stands, not a stretch
# How likely the English reader held its words (mean log probability): what it
# heard while the other was silent, and a word it was sure of, a "not", or a
# name not made one Malay word spelt this much alike ("Ghana", "ganas").
FAIRLY = -0.3
SURE = -0.05
ALIKE = 0.6
# The Malaysian reader's Chinese under this, and this much less likely than
# the English words there, is noise in clear English, not Chinese said.
DOUBT, LESS = -0.8, 0.3
# Said in English too: alone or repeated ("ya ya") they do not show Malay.
CALLS = {"ya", "eh", "ah", "hah"}
# "Can't wait" is not lost for a word that has no "not" in it.
_NOT = re.compile(r"not|never|cannot|[a-z]+n't")
_NOT_EITHER = re.compile(
    r"no|not|never|cannot|[a-z]+n't|ta(?:k|kde|kda|knak|kyah|npa)|tidak\w*|bukan\w*|belum|jangan\w*|tiada|"
    r"[不没沒唔冇别別未無无莫]"
)

Named = Callable[[Sequence[Word], Sequence[Word]], tuple[list[Word], list[Word]]]


def heard_by_both(
    english: Tokens, malaysian: Tokens, names: Named | None = None
) -> tuple[list[Word], list[Word]]:
    """The words of the English reader and of the Malaysian one, with the
    places in both, without a rude word only one of them heard. names puts the
    names of the call in both."""
    said, other = words_of(english), spelt_right(whole_thousands(words_of(malaysian, LATE_SECONDS)))
    if names:
        said, other = names(said, other)
    said, other = with_places(said, other)
    return without_rude(said, other), without_rude(other, said)


def with_malay_and_chinese(said: Sequence[Word], other: Sequence[Word]) -> list[Word]:
    """What was said: the English reader's words, with the Malay and Chinese
    ones the Malaysian reader heard."""
    if not said:
        return list(other)
    said, odd = as_both_heard(said, other), not_english(other)
    if not any(odd):
        return said
    # Places and names say nothing of the language: "Jurong, Tuas, not Changi" is English.
    towns = sum(len(place) for place in places_in([w.key for w in other]))
    rest = len(other) - towns - sum(w.name for w in other)
    if _shown(other, odd) - towns >= max(2, MOSTLY * rest):
        return _swapped(said, other, range(len(other)), odd, whole=True)
    words: list[Word] = []
    i = j = 0
    # Between two words written by both, and before the first and after the last.
    for i_next, j_next in [*_same(said, other), (len(said), len(other))]:
        gap, there, theirs = said[i:i_next], other[j:j_next], odd[j:j_next]
        new = _stretch(gap, there, theirs) if _shown(there, theirs) else range(0)
        then = said[i_next : i_next + 1]
        words += _swapped(gap, there, new, theirs, after=then) if new else gap
        words += then
        i, j = i_next + 1, j_next + 1
    return words


def not_english(words: Sequence[Word]) -> list[bool]:
    """Which words are Malay or Chinese: those surely so, and those that may
    be beside one of them or beside each other."""
    n = len(words)
    may = [maybe(w.key) for w in words]
    odd = [
        surely(w.key) or (may[i] and ((i > 0 and may[i - 1]) or (i + 1 < n and may[i + 1])))
        for i, w in enumerate(words)
    ]
    for place in places_in([w.key for w in words]):
        odd[place.start : place.stop] = [True] * len(place)
    for i in (*range(n), *reversed(range(n))):
        if may[i] and ((i > 0 and odd[i - 1]) or (i + 1 < n and odd[i + 1])):
            odd[i] = True
    return odd


def _shown(words: Sequence[Word], odd: Sequence[bool]) -> int:
    """How many words show that Malay or Chinese was spoken."""
    return sum(o and w.key not in CALLS for o, w in zip(odd, words, strict=True))


def _same(said: Sequence[Word], other: Sequence[Word]) -> list[tuple[int, int]]:
    """Where both wrote the same word within CLOSE_SECONDS, in order: the
    longest and nearest pairs (a longest common subsequence)."""
    n, m = len(said), len(other)
    mine, theirs = [w.key for w in said], [w.key for w in other]
    best = [[0.0] * (m + 1) for _ in range(n + 1)]

    def worth(i: int, j: int) -> float:
        apart = abs(said[i].start - other[j].start)
        if mine[i] != theirs[j] or apart > CLOSE_SECONDS:
            return 0.0
        return min(1.0, 0.45 + 0.12 * len(mine[i])) - 0.15 * apart

    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            w = worth(i, j)
            best[i][j] = max(best[i + 1][j], best[i][j + 1], w + best[i + 1][j + 1] if w else 0.0)
    pairs = []
    i = j = 0
    while i < n and j < m:
        w = worth(i, j)
        if w and best[i][j] == w + best[i + 1][j + 1]:
            pairs.append((i, j))
            i, j = i + 1, j + 1
        elif best[i][j] == best[i + 1][j]:
            i += 1
        else:
            j += 1
    return pairs


def _stretch(said: Sequence[Word], other: Sequence[Word], odd: Sequence[bool]) -> range:
    """The words of other to put in: its first Malay or Chinese word (odd) to
    its last, and its English beside them where the English reader has nothing,
    nothing left ("Farasada" for "Farah sudah"), or was less sure."""
    where = [n for n, o in enumerate(odd) if o]
    first, last = where[0], where[-1]

    def joins(w: Word) -> bool:
        begins, ends = other[first].start - EDGE_SECONDS, other[last].end + EDGE_SECONDS
        there = [v for v in said if shared(v, w) > SHARED_SECONDS]
        if all(begins <= v.middle <= ends for v in there):
            return True
        return not figures_in([w]) and likely(there) < w.likely

    while first > 0 and joins(other[first - 1]):
        first -= 1
    while last < len(other) - 1 and joins(other[last + 1]):
        last += 1
    return range(first, last + 1)


def _swapped(
    said: Sequence[Word],
    other: Sequence[Word],
    new: Sequence[int],
    odd: Sequence[bool],
    *,
    after: Sequence[Word] = (),
    whole: bool = False,
) -> list[Word]:
    """said, with the words of other in new in place of what the English
    reader heard at that moment. after: the word said next."""
    out = _heard_then(said, [other[n] for n in new], whole)
    numbers = numbers_in(said, after)
    out, refused = _with_its_numbers(said, other, new, odd, out=out, numbers=numbers)
    new = [n for n in new if n not in refused]
    if not any(_NOT_EITHER.fullmatch(other[n].key) for n in new):
        out = {i for i in out if not (_NOT.fullmatch(said[i].key) and said[i].likely > SURE)}
    gone, malay = [said[i] for i in sorted(out)], [other[n] for n in new if odd[n]]
    if not whole and (_doubtful(gone, malay) or _sure_name(gone, [other[n] for n in new], malay)):
        return list(said)
    places = {i: v.middle for i, v in enumerate(said)}
    for run in numbers:  # nothing comes between the words of a number
        places |= dict.fromkeys(run, (said[run[0]].start + said[run[-1]].end) / 2)
    words = [(other[n].middle, 0, n, other[n]) for n in new]
    words += [(places[i], 1, i, v) for i, v in enumerate(said) if i not in out]
    return [w for *_, w in sorted(words, key=lambda w: w[:3])]


def _heard_then(said: Sequence[Word], new: Sequence[Word], whole: bool) -> set[int]:
    """Which of said go out for new: those heard at the same moment (all when
    whole), but not what was heard, fairly surely, while the other was silent."""
    ends = max(said[-1].end, new[-1].end) if said else 0.0
    begins, ends = (0.0, ends) if whole else (new[0].start - EDGE_SECONDS, new[-1].end + EDGE_SECONDS)
    out = {i for i, v in enumerate(said) if whole or begins <= v.middle <= ends}
    for a, b in zip([begins, *(w.end for w in new)], [*(w.start for w in new), ends], strict=True):
        missed = {i for i in out if a < said[i].middle < b} if b - a >= SILENT_SECONDS else set()
        if missed and likely([said[i] for i in missed]) > FAIRLY:
            out -= missed
    return out


def _with_its_numbers(
    said: Sequence[Word],
    other: Sequence[Word],
    new: Sequence[int],
    odd: Sequence[bool],
    *,
    out: set[int],
    numbers: Sequence[range],
) -> tuple[set[int], set[int]]:
    """out without the English reader's numbers that new does not have too,
    whole, and which of new are refused for them, or cannot be right."""
    refused = {n for n in new if not can_be(other[n], said)}
    kept = {i for i in out for n in refused if shared(said[i], other[n]) > SHARED_SECONDS}
    out = set(out)
    for run in (run for run in numbers if out & set(run)):
        begins, ends = said[run[0]].start, said[run[-1]].end
        near = [
            n
            for n in new
            if n not in refused
            and other[n].end > begins - NEAR_SECONDS
            and other[n].start < ends + NEAR_SECONDS
        ]
        if figures_in(said[i] for i in run) <= figures_in(other[n] for n in near) and not kept & set(run):
            out |= set(run)
        else:
            kept |= set(run)
            there = [n for n in near if begins <= other[n].middle <= ends]
            refused |= {n for n in there if figures_in([other[n]]) or not odd[n]}
    return out - kept, refused


def _doubtful(out: Sequence[Word], odd: Sequence[Word]) -> bool:
    """Whether Chinese comes in that is noise in clear English."""
    if not out or not any(chinese(w.text) for w in odd):
        return False
    return likely(odd) < min(DOUBT, likely(out) - LESS)


def _sure_name(out: Sequence[Word], new: Sequence[Word], odd: Sequence[Word]) -> bool:
    """Whether both heard one word much alike, and the English reader was
    sure of its own: Ghana, not "ganas"."""
    if not out or len(odd) != 1 or chinese(odd[0].text) or odd[0].key in PLACES or likely(out) <= SURE:
        return False
    return SequenceMatcher(None, text_of(out).lower(), text_of(new).lower()).ratio() >= ALIKE
