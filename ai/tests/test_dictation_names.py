"""The names said on a call, written as the page spells them
(dictation/names.py): where one is looked for, and how much less likely than
what was written it may be. How likely it is comes from the sound
(second_look.py); here a stand-in says it."""

from __future__ import annotations

import math
import random
from collections.abc import Mapping

import numpy as np
import pytest

from hiringplug_ai.dictation.mixed import LATE_SECONDS
from hiringplug_ai.dictation.mixed_words import text_of, words_of
from hiringplug_ai.dictation.names import PLACES, Names, with_names
from hiringplug_ai.dictation.names_alike import BY_SOUND, Sounds, _both, alike

from .two_readers import Said, heard, said

NEVER = -1000.0


class Sound:
    """How much likelier a name is than the words written: "words = name" says
    where. Never, where nothing is said of it. It keeps what it was asked."""

    def __init__(self, english: Said, gains: Mapping[str, float]) -> None:
        self.tokens, self.gains, self.asked = english.tokens, gains, []  # type: ignore[var-annotated]

    def __call__(self, where: range, name: str) -> float:
        there = f"{''.join(self.tokens[where.start : where.stop]).strip()} = {name}"
        self.asked.append(there)
        return self.gains.get(there, NEVER)


def read(english: Said, malaysian: Said, names: list[str], gains: Mapping[str, float]) -> tuple[str, str]:
    """What both readers wrote, with the names in it."""
    sound = Sound(english, gains)
    mine, theirs = with_names(words_of(english), words_of(malaysian, LATE_SECONDS), Names(names), sound)
    return text_of(mine), text_of(theirs)


NOTHING = Said("", [], [], [])


def test_words_that_sound_like_a_name_are_the_name_where_the_sound_allows_it() -> None:
    english = said("she said new rule ain worked there.")
    names = ["Nurul Ain binti Hassan"]
    for gain, text in (
        (2.0, "she said Nurul Ain worked there."),
        (-13.9, "she said Nurul Ain worked there."),
        (-14.1, "she said new rule ain worked there."),
        (-math.inf, "she said new rule ain worked there."),
    ):
        got, _ = read(english, NOTHING, names, {"new rule ain = Nurul Ain": gain})
        assert got == text, gain


def test_the_shorter_a_name_the_surer_it_must_be() -> None:
    # Four letters, six, eight, more; and what is written instead of each.
    for name, wrote, least in (
        ("Mira", "mera", 3),
        ("Arif Tan", "a reef tan", 14),
        ("Hafiz", "half is", 6),
        ("Northwind Trading", "north when trading", 20),
    ):
        english = said(f"okay {wrote} then")
        for less, text in ((least - 0.1, name), (least + 0.1, wrote)):
            assert read(english, NOTHING, [name], {f"{wrote} = {name}": -less})[0] == f"okay {text} then"


def test_words_that_only_look_a_little_like_it_are_not_asked_about() -> None:
    for name, wrote in (("Intel Contoh", "in travel"), ("Hana", "handle"), ("Dana Lim", "the day in")):
        english = said(f"she works {wrote} now")
        sound = Sound(english, {})
        with_names(words_of(english), [], Names([name]), sound)
        assert sound.asked == [], name


def test_what_is_written_right_keeps_its_marks_and_takes_the_pages_capitals() -> None:
    english = said("I am dana lim, and Farah's boss at northwind.")
    names = ["Dana Lim", "Farah", "Northwind Trading"]
    # No need to ask about a name that is there letter for letter.
    assert read(english, NOTHING, names, {})[0] == "I am Dana Lim, and Farah's boss at Northwind."
    english = said("it was Fara's, yes")
    assert read(english, NOTHING, names, {"Fara's, = Farah's,": -1})[0] == "it was Farah's, yes"


def test_of_names_that_share_a_word_the_longest_wins() -> None:
    english = said("hello new rule ayn hassan speaking")
    gains = {
        "new rule = Nurul": 5.0,
        "new rule ayn = Nurul Ain": 1.0,
        "new rule ayn hassan = Nurul Ain Hassan": -4.0,
    }
    assert read(english, NOTHING, ["Nurul Ain Hassan"], gains)[0] == "hello Nurul Ain Hassan speaking"
    # That one not likely enough, the next.
    gains["new rule ayn hassan = Nurul Ain Hassan"] = -40
    assert read(english, NOTHING, ["Nurul Ain Hassan"], gains)[0] == "hello Nurul Ain Hassan speaking"
    # Two moments that share no word are both it.
    english = said("a reef is here and a riff too")
    gains = {"a reef = Arif": -2, "a riff = Arif": -2}
    assert read(english, NOTHING, ["Arif"], gains)[0] == "Arif is here and Arif too"


def test_an_amount_or_a_not_is_lost_for_no_name_that_is_not_likelier() -> None:
    for wrote, name in (("not here", "Noor Hera"), ("can't in", "Kantin Ria"), ("five k", "Fifi K")):
        english = said(f"it is {wrote} okay")
        found = Names([name]).all[0].text
        for gain, text in ((-0.1, wrote), (0.1, found)):
            got, _ = read(english, NOTHING, [name], {f"{wrote} = {found}": gain})
            assert got == f"it is {text} okay"
    # Numbers alone are never a name.
    english = said("I ask for sixty now")
    assert read(english, NOTHING, ["Siti Sixty"], {"sixty = Siti": 9})[0] == "I ask for sixty now"


def test_a_name_among_malay_words_is_found_by_what_the_other_reader_heard() -> None:
    # The English reader writes anything at all for it.
    english = said("saya kerja the knack ooh lah dengan@2.4 kawan")
    malaysian = heard("saya kerja di@0.8 naku@1.2 la@2.0 dengan@2.4 kawan")
    gains = {"knack ooh = Nakula": -20, "knack ooh lah = Nakula": -20, "ooh lah = Nakula": -20}
    got, theirs = read(english, malaysian, ["Nakula"], gains)
    assert (got, theirs) == (text_of(words_of(english)), text_of(words_of(malaysian)))
    gains = {"knack ooh lah = Nakula": -5}
    got, theirs = read(english, malaysian, ["Nakula"], gains)
    assert got == "saya kerja the Nakula dengan kawan"
    assert theirs == "saya kerja di Nakula dengan kawan", "in both, for them to be put together"


def test_twice_as_much_is_allowed_where_the_other_reader_heard_the_name_itself() -> None:
    english = said("I met a fever@1.0 here@1.6")
    for wrote, text in (("Hafiz", "Hafiz"), ("sofa", "a fever")):
        malaysian = heard(f"I met@0.4 {wrote}@0.9 here@1.6")
        got, _ = read(english, malaysian, ["Hafiz"], {"a fever = Hafiz": -11})
        assert got == f"I met {text} here", wrote


def test_malay_words_are_lost_for_no_name() -> None:
    # "saya rasa" (I feel), which the English reader wrote as it could.
    english = said("okay Sara's a@0.9 good one")
    for there, text in (("saya rasa@0.8", "Sara's a"), ("Sarah a@0.9", "Sarah's a")):
        malaysian = heard(f"okay {there} good@1.2 one")
        got, theirs = read(english, malaysian, ["Sarah"], {"Sara's = Sarah's": 9})
        assert got == f"okay {text} good one"
        assert theirs == text_of(words_of(malaysian)), "none of its words is lost"


def test_a_name_is_looked_for_in_the_few_places_most_like_it() -> None:
    english = said(" ".join(["a rif"] * 10 + ["arif", "hello"]))
    sound = Sound(english, {})
    mine, _ = with_names(words_of(english), [], Names(["Arif"]), sound)
    assert len(sound.asked) == PLACES
    assert text_of(mine).endswith("a rif Arif hello"), "written right it needs no asking"


def test_without_names_nothing_changes() -> None:
    english, malaysian = said("I live in Ipoh, okay"), heard("I live in ipoh okey")
    assert read(english, malaysian, [], {}) == ("I live in Ipoh, okay", "I live in ipoh okey")
    assert with_names([], [], Names(["Dana Lim"]), Sound(NOTHING, {})) == ([], [])


def apart(a: str, b: str) -> int:
    """Letters to change, put in or leave out to make a of b: by the usual table."""
    row = list(range(len(b) + 1))
    for n, x in enumerate(a, 1):
        before, row[0] = row[0], n
        for m, y in enumerate(b, 1):
            before, row[m] = row[m], min(row[m] + 1, row[m - 1] + 1, before + (x != y))
    return row[-1]


def test_how_alike_two_texts_are_is_their_letters_and_their_sounds() -> None:
    assert alike("Nurul Ain", "nurul ain") == 1.0
    assert alike("Phua", "Fua") > alike("Phua", "Pua"), "as it sounds, not only as it is spelt"
    assert alike("Dana", "") == 0.0
    draw = random.Random(4)  # noqa: S311 # for a test
    texts = ["".join(draw.choices("abcdhknorsuz ", k=draw.randint(1, 40))).strip() or "a" for _ in range(60)]
    much = np.array([[alike(a, b) for b in texts] for a in texts])
    for a, row in zip(texts, much, strict=True):
        for b, got in zip(texts, row, strict=True):
            (sound_a, spelt_a), (sound_b, spelt_b) = _both(a), _both(b)
            same = [
                1 - apart(x, y) / max(len(x), len(y)) if x and y else 0.0
                for x, y in ((sound_a, sound_b), (spelt_a, spelt_b))
            ]
            assert got == pytest.approx(BY_SOUND * same[0] + (1 - BY_SOUND) * same[1])
    # Many with many: every pair as alike as wanted, and no other.
    least = np.full((60, 60), 0.4)
    least[7] = np.inf
    near = {(n, m): p for n, m, p in Sounds(texts).near(Sounds(texts), least)}
    assert near == {(int(n), int(m)): much[n, m] for n, m in zip(*np.nonzero(much >= least), strict=True)}
    assert any(n != m for n, m in near)
