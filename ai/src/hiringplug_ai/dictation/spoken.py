"""Whose words stand for a stretch of speech: one rule for every call, set to
English, Malay or Chinese, for people change language in the middle of one.

The English reader's do, with the Malay and Chinese words the Malaysian one
heard in between (mixed.py). But

- a stretch in Malay is the Malaysian reader's alone: there the English one
  writes words and amounts nobody said;
- Chinese is the Chinese reader's (chinese_reader.py), and the English around
  it the English one's, also where the Chinese one wrote nothing for it. It is
  asked where a passage of Chinese was heard, and where neither of the others
  knew the words, or wrote hardly any: Cantonese is noise to both. So clear
  English costs no more than before. In a call set to Chinese it is asked for
  everything.

Pure: what the readers wrote in, the words out. The numbers were measured on
public recordings of Malay, Mandarin, Cantonese, and English with each."""

from __future__ import annotations

import dataclasses
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from itertools import groupby, pairwise
from operator import itemgetter

from ..cvstudio_blind_guard import ordinary_word
from .malay_words import chinese
from .mixed import SILENT_SECONDS, Named, heard_by_both, not_english, with_malay_and_chinese
from .mixed_numbers import can_be, figures_in
from .mixed_rude import without_rude
from .mixed_words import COMMA, LAST_SECONDS, WORD_SECONDS, Tokens, Word, likely, text_of, words_of
from .places import places_in
from .sure import CHARACTERS_A_WORD, enough

# How likely a reader held what it wrote (the mean log probability of it).
UNSURE = -0.25  # the English reader, under it: guessing
LOST, LOST_TOO = -0.35, -0.45  # the English reader and the Malaysian one: neither knew the language
GUESSED = -0.5  # one word of the English reader's
HELD, PASSAGE_HELD = -1.0, -0.6  # the Chinese reader's: noise is under the first; a passage put in English

# Of the Malaysian reader's words Malay: a part, where the English one was unsure; or most.
MALAY_PART, MALAY_MOST = 0.2, 0.6
AT_LEAST = 0.5  # as much as the English reader wrote: less, and it was silent for a while
SURE = -0.15  # a figure the English reader was this sure of is never lost for its words

# The Chinese reader is asked where the Malaysian one wrote so many Chinese
# characters in a row, or where for so long nobody wrote a word they held.
CHARACTERS_IN_A_ROW, SECONDS_UNKNOWN = 3, 2.0
FEWEST = 2  # characters it writes, at least
# Of what a reader wrote in Chinese: some, most of it, all.
CHINESE_SOME, CHINESE_MOST, CHINESE_ALL = 0.3, 0.6, 0.9
PASSAGE = 4  # characters in a row, put into English or Malay
ENGLISH_THERE = 0.35  # of a passage's time: words the English reader was sure of
AS_SURE, AS_MUCH = 0.1, 0.8  # the Malaysian reader's own Chinese with English in it stands, if it is
ENGLISH_HELD, ENGLISH_AS_MUCH = -0.35, 0.6  # the English reader's words, for those between Chinese ones
PAUSE_SECONDS = 0.5  # between two characters: a comma
NEAR_SECONDS = 0.1  # a word whose middle is this far outside a moment is still of it

NUMERALS = "零〇一二两兩三四五六七八九十百千万萬亿億半点點"
# Said in every language here: they show none.
_SOUNDS = "ah aiya eh er ha herm hmm hor la lah leh lor mah meh oh ok okay uh um wah ya"
SOUNDS = frozenset(_SOUNDS.split())
# Characters only Cantonese is written with.
_CANTONESE = re.compile("[嘅喺咗哋唔啲佢冇嚟咁嘢俾瞓嗰噉乜攞揾搵㗎噶啱喐揸哂]")
_DIGIT = re.compile(r"\d")


@dataclass(frozen=True)
class Spoken:
    words: list[Word]
    # Whether another language was spoken, by a reader that knows it: then it
    # does not matter what the English one made of it.
    foreign: bool = False

    @property
    def text(self) -> str:
        return text_of(self.words)


def spoken(
    english: Tokens,
    malaysian: Tokens,
    seconds: float,
    *,
    names: Named | None = None,
    ask: Callable[[], Tokens | None] = lambda: None,
    always: bool = False,
) -> Spoken:
    """What was said in so many seconds of speech, by what the English reader
    and the Malaysian one wrote. ask: has the Chinese reader read them too
    (None: not there); always: a call set to Chinese."""
    said, other = heard_by_both(english, malaysian, names)
    neither = _sure(english) < LOST and _sure(malaysian) < LOST_TOO  # knew the language
    lost = neither and seconds >= SECONDS_UNKNOWN
    malay = _in_malay(said, other, english)
    words = malay.words if malay else with_malay_and_chinese(said, other)
    worth = (
        lost
        or _passages(other, CHARACTERS_IN_A_ROW)
        or _unknown(said, other, seconds) >= SECONDS_UNKNOWN
        or not enough(text_of(words), seconds)
    )
    read = ask() if always or worth else None
    if read is None or _characters(read.text) < FEWEST or _sure(read) < HELD:
        return malay or Spoken(words)
    # In a call set to Chinese a short answer is enough ("三个月"), where its reader held it.
    lost = lost or (neither and always and _sure(read) >= PASSAGE_HELD)
    theirs = _with_commas(without_rude(words_of(read), said))
    if _share(theirs) >= CHINESE_MOST and _in_chinese(other, malaysian, theirs, lost=lost):
        return Spoken(_with_missed(_with_english(theirs, said), said), foreign=True)
    put_in = _with_passages(words, _passages(theirs, PASSAGE), said, other)
    if not put_in:
        return malay or Spoken(words)
    if malay:
        return Spoken(put_in, foreign=True)
    return Spoken(_with_missed(_with_surer(put_in, said, other, theirs), said), foreign=True)


def may_be_chinese(malaysian: Tokens, seconds: float) -> bool:
    """Whether the Chinese reader may be asked, by what the Malaysian one
    wrote alone: it can begin then, before the English one is done."""
    other = words_of(malaysian)
    return bool(
        _sure(malaysian) < LOST_TOO
        or _passages(other, CHARACTERS_IN_A_ROW)
        or _unknown([], other, seconds) >= SECONDS_UNKNOWN
    )


def _in_malay(said: Sequence[Word], other: Sequence[Word], english: Tokens) -> Spoken | None:
    """The Malaysian reader's words, where the stretch is Malay; the English
    one's only where that one wrote none and it was sure of its own."""
    towns = {n for place in places_in([w.key for w in other]) for n in place}
    both = {w.key for w in said}
    # Of each word that shows a language: is it on the list of Malay ones, and on none.
    shown = [
        (o and not chinese(w.text), _in_no_list(w))
        for n, (w, o) in enumerate(zip(other, not_english(other), strict=True))
        if n not in towns and not w.name and not _DIGIT.search(w.text) and w.key not in SOUNDS
        # On none, and written by both readers: a word of the trade (fintech,
        # onsite), said in English calls as in Malay ones. It shows neither.
        if o or w.key not in both or not _in_no_list(w)
    ]
    malay = [is_listed or on_none for is_listed, on_none in shown]
    # A word that is surely Malay, not only English spelt badly ("fin tek").
    listed = any(is_listed for is_listed, _ in shown)
    if not listed and _sure(english) >= UNSURE:
        return None
    if sum(malay) < 2 or sum(map(_spoken_in, other)) < AT_LEAST * sum(map(_spoken_in, said)):
        return None
    if sum(malay) < MALAY_MOST * len(malay):
        if not listed or sum(malay) < MALAY_PART * len(malay) or _sure(english) >= UNSURE:
            return None
        figures = figures_in(w for w in said if w.likely >= SURE)
        if not (figures <= figures_in(other) and all(can_be(w, said) for w in other)):
            return None
    return Spoken(_with_heard_alone(other, said), foreign=True)


def _with_heard_alone(other: Sequence[Word], said: Sequence[Word]) -> list[Word]:
    """The Malaysian reader's words, with the English one's where that one
    wrote nothing: those it was sure of, and in more than a pause those it held."""
    words: list[Word] = []
    for before, after in pairwise([None, *other, None]):
        words += [before] if before else []
        begins = before.start + _spoken_in(before) * WORD_SECONDS if before else 0.0
        there = [w for w in said if w.start >= begins and (after is None or w.end <= after.start)]
        if _heard_alone(there, before, after, begins):
            words += there
    return words


def _with_missed(words: Sequence[Word], said: Sequence[Word]) -> list[Word]:
    """Words with Chinese in them, with the English one's in each pause and
    before and after: the Chinese reader writes nothing for much of the English
    beside its own (a whole "I worked at Shopee"). What that one guessed at
    first and last is what it made of the Chinese."""
    out: list[Word] = []
    for before, after in pairwise([None, *words, None]):
        out += [before] if before else []
        if before and after and after.start - before.start < PAUSE_SECONDS:
            continue
        begins = min(before.end, before.start + _spoken_in(before) * WORD_SECONDS) if before else 0.0
        there = [w for w in said if w.start >= begins and (after is None or w.end <= after.start)]
        there = [w for w in there if w not in words]  # a number put in whole, a character early
        while there and there[0].likely < GUESSED:
            there = there[1:]
        while there and there[-1].likely < GUESSED:
            there = there[:-1]
        if _heard_alone(there, before, after, begins):
            if before:  # no comma where words come in
                out[-1] = dataclasses.replace(before, text=before.text.removesuffix(COMMA))
            out += there
    return out


def _heard_alone(there: Sequence[Word], before: Word | None, after: Word | None, begins: float) -> bool:
    """Whether the English reader's words between two of another reader's, from
    when the first was over, were said: more than a sound or a word beside them
    again, and it was sure of them, or in more than a pause held them."""
    if not {w.key for w in there} - SOUNDS - {w.key for w in (before, after) if w}:
        return False
    silent = (after.start if after else there[-1].end) - (begins if before else there[0].start)
    return likely(there) >= (UNSURE if silent >= SILENT_SECONDS else SURE)


def _in_chinese(other: Sequence[Word], malaysian: Tokens, theirs: Sequence[Word], *, lost: bool) -> bool:
    """Whether the whole stretch is Chinese: the Malaysian reader wrote little
    else, or knew none of it, or it is Cantonese, of which it knows little."""
    share = _share(other)
    if share >= CHINESE_ALL or (lost and share < CHINESE_SOME):
        return True
    text = text_of(theirs)
    cantonese = len(_CANTONESE.findall(text))
    known = _sure(malaysian) >= LOST_TOO and (cantonese < 2 or cantonese < 0.05 * _characters(text))
    return share >= CHINESE_SOME and not known


def _with_english(theirs: Sequence[Word], said: Sequence[Word]) -> list[Word]:
    """The Chinese reader's words, with the English one's in place of each run
    of English between them, where that one has as much there and held it."""
    out: list[Word] = []
    i = 0
    while i < len(theirs):
        if chinese(theirs[i].text):
            out.append(theirs[i])
            i += 1
            continue
        j = i
        while j < len(theirs) and not chinese(theirs[j].text):
            j += 1
        run = list(theirs[i:j])
        begins = max(theirs[i - 1].end if i else 0.0, run[0].start - 0.4)
        ends = min(theirs[j].start if j < len(theirs) else float("inf"), run[-1].end + 0.5)
        there = _beside(_between(said, begins, ends), theirs[i - 1 : i], theirs[j : j + 1])
        out += there if there and _as_much(there, run) and likely(there) >= ENGLISH_HELD else run
        i = j
    return out


def _with_surer(
    words: Sequence[Word], said: Sequence[Word], other: Sequence[Word], theirs: Sequence[Word]
) -> list[Word]:
    """The words of a stretch with Chinese in it, with the English one's in
    place of each run of English the Malaysian reader wrote, where that one was
    surer: a stretch mostly Chinese is all the Malaysian reader's (mixed.py),
    and "pieces of gold" is "pieces of coal" to it. So is what it wrote in
    Chinese where the Chinese reader (theirs) heard none: "so your expected is"
    was 所有在地里."""
    known = [w for w in theirs if chinese(w.text)]
    odd = [
        bool(_between(known, w.start - WORD_SECONDS, w.end + WORD_SECONDS)) if chinese(w.text) else is_odd
        for w, is_odd in zip(words, not_english(words), strict=True)
    ]
    out: list[Word] = []
    its = [w in other and not is_odd for w, is_odd in zip(words, odd, strict=True)]
    for is_its, both in groupby(zip(its, words, strict=True), key=itemgetter(0)):
        run = [w for _, w in both]
        there = _between(said, run[0].start, run[-1].end) if is_its else []
        surer = there and _as_much(there, run) and likely(there) > likely(run)
        if surer and figures_in(run) <= figures_in(there):
            run = [w for w in there if w not in words]
        out += run
    return out


def _as_much(there: Sequence[Word], run: Sequence[Word]) -> bool:
    return sum(len(w.key) for w in there) >= ENGLISH_AS_MUCH * sum(len(w.key) for w in run)


def _beside(there: Sequence[Word], before: Sequence[Word], after: Sequence[Word]) -> list[Word]:
    """The English reader's words between two characters, without those said at
    the very moment of one so short that it is near enough to both its sides:
    they are what that reader made of it, and would be written on each."""
    return [
        w
        for w in there
        if not any(w.middle <= min(c.end, c.start + NEAR_SECONDS) for c in before)
        and not any(w.middle >= max(c.start, c.end - NEAR_SECONDS) for c in after)
    ]


def _with_passages(
    words: list[Word], passages: Sequence[list[Word]], said: Sequence[Word], other: Sequence[Word]
) -> list[Word]:
    """The words of an English or Malay stretch, with each passage in Chinese
    where it was said; none when no passage stands."""
    put_in = False
    for passage in passages:
        begins, ends = _time_of(passage, said)
        there, own = _between(said, begins, ends), _between(other, begins, ends)
        inside = [w for w in there if passage[0].start < w.start and w.end <= passage[-1].start]
        whole = _with_missed(passage, inside)  # what was said in its pauses is not in its place
        there = [w for w in there if w not in whole]
        english = sum(w.end - w.start for w in there) >= ENGLISH_THERE * (ends - begins)
        if likely(passage) < PASSAGE_HELD or (there and english and likely(there) >= UNSURE):
            continue
        both = any(chinese(w.text) for w in own) and any(_shows_english(w) for w in own)
        if both and likely(own) >= likely(passage) - AS_SURE and _size(own) >= AS_MUCH * _size(passage):
            whole = own  # Mandarin with English in it: that one knows it well
        out = _between(words, begins, ends)
        words = [w for w in words if w not in out]
        at = next((n for n, w in enumerate(words) if w.middle > begins), len(words))
        words[at:at] = whole
        put_in = True
    return words if put_in else []


def _time_of(passage: Sequence[Word], said: Sequence[Word]) -> tuple[float, float]:
    """From when to when a passage was said. Its reader tells when a character
    began, not when it ended, and may write nothing for the English beside it:
    a word the English reader was sure of, over before the first character or
    begun after the last had its time, is not of the passage."""
    begins, ends = passage[0].start, passage[-1].end
    past = passage[-1].start + LAST_SECONDS
    held = [w for w in said if w.likely >= SURE]
    begins = max([begins, *(w.end + NEAR_SECONDS for w in held if w.end <= begins)])
    ends = min([ends, *(w.start - NEAR_SECONDS for w in held if w.start >= past)])
    return begins, ends


def _with_commas(words: Sequence[Word]) -> list[Word]:
    """The Chinese reader's words, a character each, with a comma at each
    pause between two of them: it writes no marks. None inside a number."""
    out = []
    for w, after in zip(words, [*words[1:], None], strict=True):
        pause = (
            after is not None
            and chinese(w.text[-1:])
            and chinese(after.text[:1])
            and after.start - w.start >= PAUSE_SECONDS
            and not (w.text[-1] in NUMERALS and after.text[0] in NUMERALS)
        )
        out.append(dataclasses.replace(w, text=w.text + COMMA) if pause else w)
    return out


def _passages(words: Sequence[Word], fewest: int) -> list[list[Word]]:
    """The runs of at least so many Chinese characters, with nothing else in them."""
    runs: list[list[Word]] = [[]]
    for w in words:
        if chinese(w.text):
            runs[-1].append(w)
        elif runs[-1]:
            runs.append([])
    return [run for run in runs if sum(_characters(w.text) for w in run) >= fewest]


def _unknown(said: Sequence[Word], other: Sequence[Word], seconds: float) -> float:
    """The longest time neither reader wrote a word it held (the Malaysian
    one's Chinese does not count)."""
    known = [(w.start, w.end) for w in said if w.likely >= GUESSED]
    known += [(w.start, w.end) for w in other if w.likely >= LOST_TOO and not chinese(w.text)]
    at = longest = 0.0
    for begins, ends in sorted(known):
        longest, at = max(longest, begins - at), max(at, ends)
    return max(longest, seconds - at)


def _between(words: Sequence[Word], begins: float, ends: float) -> list[Word]:
    return [w for w in words if begins - NEAR_SECONDS <= w.middle <= ends + NEAR_SECONDS]


def _sure(read: Tokens) -> float:
    ps = read.logprobs or []
    return sum(ps) / len(ps) if ps else -9.0


def _characters(text: str) -> int:
    return sum(map(chinese, text))


def _size(words: Sequence[Word]) -> float:
    """How many words that is, a Chinese character less than one."""
    return sum(_characters(w.text) / CHARACTERS_A_WORD if chinese(w.text) else 1.0 for w in words)


def _share(words: Sequence[Word]) -> float:
    """How much of it is Chinese."""
    return _size([w for w in words if chinese(w.text)]) / _size(words) if words else 0.0


def _shows_english(w: Word) -> bool:
    return not chinese(w.text) and w.key not in SOUNDS


def _in_no_list(w: Word) -> bool:
    """A word that is no English one, nor a name by its capital: Malay, as the
    Malaysian reader writes it, more than malay_words.py has."""
    word = w.key
    letters = word.isascii() and word.isalpha() and len(word) > 1
    return letters and w.text[:1].islower() and word not in SOUNDS and not ordinary_word(word)


def _spoken_in(w: Word) -> float:
    """How many words it takes to say it: RM9,270 is six in Malay, "sembilan
    ribu dua ratus tujuh puluh"."""
    if chinese(w.text):
        return max(1, _characters(w.text)) / CHARACTERS_A_WORD
    figure = re.sub(r"[^\d.]", "", w.text).strip(".").split(".")[0]
    return max(1, _words_of_number(int(figure))) if figure else 1


def _words_of_number(n: int) -> int:
    for unit in (10**6, 1000, 100):
        if n >= unit:
            many = n // unit  # "a thousand", "a hundred": seribu, seratus
            return (
                (0 if many == 1 and unit < 10**6 else _words_of_number(many)) + 1 + _words_of_number(n % unit)
            )
    if n >= 20:
        return 2 + (n % 10 > 0)
    return 2 if n >= 12 else int(n > 0)  # sebelas is one word, dua belas two
