"""The names said on a call, written as the page spells them
(dictation/names.py): where one is looked for, and how much less likely than
what was written it may be. How likely it is comes from the sound
(second_look.py); here a stand-in says it."""

from __future__ import annotations

import math
import random
from collections.abc import Mapping
from functools import partial

import numpy as np
import pytest

from hiringplug_ai.dictation.mixed import LATE_SECONDS, with_malay_and_chinese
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
    # No need to ask about a name that is there letter for letter, nor is a word beside it part of it.
    for gains in ({}, {"am dana lim, = Dana Lim,": 1.0}):
        assert read(english, NOTHING, names, gains)[0] == "I am Dana Lim, and Farah's boss at Northwind."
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


def test_where_the_english_reader_was_silent_the_other_alone_says_a_name() -> None:
    # It leaves out many a sentence that is mostly Malay.
    names = ["Contoh Logistik Sdn Bhd", "Wei Ling", "Salina Aziz"]
    english = said("so@0.0 two months.")
    for wrote, text in (
        ("kerja di contoh logistic, per five years", "kerja di Contoh Logistik, per five years"),
        ("kerja dengan weling contoh logistik lagi", "kerja dengan Wei Ling Contoh Logistik lagi"),
        ("kerja dengan selina dulu", "kerja dengan Salina dulu"),
        # An everyday word for a name of one word, or less like it: as heard.
        ("kerja dengan saline dulu", "kerja dengan saline dulu"),
        ("kerja di contoh logis dulu", "kerja di contoh logis dulu"),
    ):
        malaysian = heard(f"so two months. {wrote.replace('kerja', 'kerja@2.0')}")
        sound = Sound(english, {})
        with_names(words_of(english), words_of(malaysian, LATE_SECONDS), Names(names), sound)
        assert sound.asked == [], "there is nothing to compare it with"
        assert read(english, malaysian, names, {}) == ("so two months.", f"so two months. {text}")
    # Some of it written by both, or beside a word of the English reader's: the sound is asked.
    english = said("so two months. chantal@3.0")
    malaysian = heard("so two months. kerja@2.0 di contoh logistic")
    assert read(english, malaysian, names, {})[1] == "so two months. kerja di contoh logistic"
    assert read(english, malaysian, names, {"chantal = Contoh Logistik": -9}) == (
        "so two months. Contoh Logistik",
        "so two months. kerja di Contoh Logistik",
    )


def test_an_everyday_word_or_place_both_readers_wrote_stays() -> None:
    # Two readers do not both write "Hong Kong" for a Hong Keong: he must be nearly as likely.
    english = said("we were in Hong@1.2 Kong@1.6 last year")
    for wrote, less, text in (
        ("Hong@1.2 Kong@1.6", 8, "Hong Kong"),
        ("Hong@1.2 Kong@1.6", 2.9, "Hong Keong"),
        ("Hong@1.2 Keong@1.6", 27, "Hong Keong"),
        ("home@1.2 comb@1.6", 13, "Hong Keong"),
    ):
        malaysian = heard(f"we were in {wrote} last@2.0 year")
        got, _ = read(english, malaysian, ["Lim Hong Keong"], {"Hong Kong = Hong Keong": -less})
        assert got == f"we were in {text} last year", (wrote, less)
    # Nor is the half of it a name with the word before.
    english = said("a Holy@0.4 Hong@0.8 Kong@1.2 day")
    malaysian = heard("\u6211 Hong@0.8 Kong@1.2 day")
    got, _ = read(english, malaysian, ["Wong Hong Leong"], {"Holy Hong = Hong Leong": -8.5})
    assert got == "a Holy Hong Kong day"
    # But a name of two everyday words written as one is that name.
    english = said("I left Blue@0.8 Water@1.2 in May")
    malaysian = heard("I left blue@0.8 water@1.2 in@1.6 May")
    got, _ = read(english, malaysian, ["Bluewater Logistics"], {"Blue Water = Bluewater": -27})
    assert got == "I left Bluewater in May"


def test_one_everyday_word_is_a_short_name_only_if_nearly_as_likely() -> None:
    for wrote, text in (("sing", "sing"), ("sink", "sink"), ("sinh", "Singh")):
        english = said(f"twenty {wrote} dollars")
        got, _ = read(english, NOTHING, ["Ravi Singh"], {f"{wrote} = Singh": -4.8})
        assert got == f"twenty {text} dollars"
    got, _ = read(said("ask sing about it"), NOTHING, ["Ravi Singh"], {"sing = Singh": -2.9})
    assert got == "ask Singh about it"


def test_the_words_beside_a_name_stay() -> None:
    # The moment the other reader heard it at takes in the "or" before it.
    english = said("in Klang or@1.1 Suba.@1.3 Yes")
    malaysian = heard("in Klang@0.4 or@0.8 Subang.@1.1 Yes@1.8")
    gains = {"or Suba. = Subang.": -6, "Suba. = Subang.": -2}
    assert read(english, malaysian, ["Subang"], gains)[0] == "in Klang or Subang. Yes"
    # Where no part of them is like it, they were all written for the name.
    english = said("in Klang or@1.1 sofa@1.3 Yes")
    gains = {"or sofa = Subang": -6, "sofa = Subang": -2}
    assert read(english, malaysian, ["Subang"], gains)[0] == "in Klang Subang Yes"


def test_of_two_names_for_one_word_the_likelier_wins() -> None:
    english = said("thank you ahmad then")
    names = ["Muhammad Faiz", "Ahmed Faiz"]
    gains = {"ahmad = Muhammad": -12.7, "ahmad = Ahmed": -0.1}
    assert read(english, NOTHING, names, gains)[0] == "thank you Ahmed then"
    # For what is written as one of them no other is put.
    gains = {"ahmad = Muhammad": 4.0, "ahmad = Ahmed": 4.0}
    assert read(english, NOTHING, [*names, "Ahmad"], gains)[0] == "thank you Ahmad then"


def test_malay_words_are_lost_for_no_name() -> None:
    # "saya rasa" (I feel), which the English reader wrote as it could.
    english = said("okay Sara's a@0.9 good one")
    for there, text in (("saya rasa@0.8", "Sara's a"), ("Sarah a@0.9", "Sarah's a")):
        malaysian = heard(f"okay {there} good@1.2 one")
        got, theirs = read(english, malaysian, ["Sarah"], {"Sara's = Sarah's": 9})
        assert got == f"okay {text} good one"
        assert theirs == text_of(words_of(malaysian)), "none of its words is lost"
    # "yang kat" (that at): each is an English word or a name too, but not both.
    english = said("I went to Duwanyang@1.2 cat@1.8 block")
    gains = {"Duwanyang = Nanyang": 9}
    malaysian = heard("I went to the@1.2 one@1.3 yang@1.4 kat@1.8 belah")
    got, theirs = read(english, malaysian, ["Nanyang"], gains)
    assert got == "I went to Duwanyang cat block"
    assert theirs == "I went to the one yang kat belah"
    malaysian = heard("I went to the@1.2 one@1.3 young@1.4 cat@1.8 block")
    assert read(english, malaysian, ["Nanyang"], gains)[0] == "I went to Nanyang cat block"


def test_chinese_words_beside_a_name_stay() -> None:
    # They have no letters, so with them its words are no less like the name.
    english = said("hiking holy Hana@1.2 is good")
    malaysian = heard("hiking \u6211@0.5 \u89c9@0.7 \u5f97@0.9 Hana@1.2 is good")
    got, theirs = read(english, malaysian, ["Hana Aziz"], {})
    assert got == text_of(words_of(english))
    assert theirs == text_of(words_of(malaysian))


def test_a_name_is_looked_for_in_the_few_places_most_like_it() -> None:
    english = said(" ".join(["a rif"] * 10 + ["arif", "hello"]))
    sound = Sound(english, {})
    mine, _ = with_names(words_of(english), [], Names(["Arif"]), sound)
    assert len(sound.asked) == PLACES
    assert text_of(mine).endswith("a rif Arif hello"), "written right it needs no asking"


def test_words_are_not_lost_should_looking_for_names_break(caplog: pytest.LogCaptureFixture) -> None:
    english, malaysian = said("she said new rule ain, okay"), heard("she said nuru lain okay")

    def breaks(where: range, name: str) -> float:
        raise ValueError(f"no such part: {name}")

    mine, theirs = with_names(words_of(english), words_of(malaysian), Names(["Nurul Ain"]), breaks)
    assert (text_of(mine), text_of(theirs)) == ("she said new rule ain, okay", "she said nuru lain okay")
    assert "names not looked for: ValueError in breaks" in caplog.text
    assert "Nurul" not in caplog.text, "whose name it was stays unsaid"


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


@pytest.mark.parametrize(
    ("wrote", "asked", "malaysian", "gain", "text"),
    [
        # "Lim" was not said: neither reader has a word for it.
        ("Dana is based in Ipoh", "Dana is", "dana is based in ipoh", -12.0, None),
        ("Dana is based in Ipoh", "Dana", "dana is based in ipoh", -12.0, None),
        ("Dana is based in Ipoh", "Dana", "", -12.0, None),
        ("this is Dana, hello", "is Dana,", "this is dana hello", -12.0, None),
        # Or hardly less likely than what was written.
        ("Dana is based in Ipoh", "Dana is", "dana is based in ipoh", -2.9, "Dana Lim based in Ipoh"),
        # It was: one of the two has a word like it, or the English one no word there is.
        (
            "Dana limb is based in Ipoh",
            "Dana limb",
            "dana is based in ipoh",
            -12.0,
            "Dana Lim is based in Ipoh",
        ),
        ("Dana in is based in Ipoh", "Dana in", "dana lim is based", -12.0, "Dana Lim is based in Ipoh"),
        ("Dana lerm is based in Ipoh", "Dana lerm", "dana is based", -12.0, "Dana Lim is based in Ipoh"),
    ],
)
def test_a_name_said_in_part_does_not_get_the_rest(
    wrote: str, asked: str, malaysian: str, gain: float, text: str | None
) -> None:
    gains = {f"{asked} = Dana Lim{',' if asked.endswith(',') else ''}": gain}
    assert read(said(wrote), heard(malaysian), ["Dana Lim"], gains)[0] == (text or wrote)


@pytest.mark.parametrize("own", ["'s", "\u2019s"])
def test_a_name_that_ends_in_s_of_its_own_has_it_once(own: str) -> None:
    name = f"Nakula{own}"
    twice = {f"Nakula's{end} = {name}'s{end}": -1.0 for end in ("", ",")}
    for wrote in ("I was at Nakula's for two years", "I was at Nakula's, yes"):
        assert read(said(wrote), heard(wrote), [name], twice) == (wrote.replace("Nakula's", name),) * 2
    english = said("I was at Nacula's, yes")
    assert read(english, NOTHING, [name], {f"Nacula's, = {name},": -1.0})[0] == f"I was at {name}, yes"
    # A name that only ends in an s is not one of them.
    english = said("it was Nakula's, yes")
    assert read(english, NOTHING, ["Nakulas"], {})[0] == "it was Nakula's, yes"


def test_a_name_with_an_and_is_looked_for_as_it_is_said() -> None:
    english = said("he left blue water and north wind, last year")
    name, gains = "Bluewater & Northwind", {"blue water and north wind, = Bluewater and Northwind,": -9.0}
    for spelt in (name, name.replace("&", "+")):
        assert read(english, NOTHING, [spelt], gains)[0] == f"he left {spelt}, last year"
    english = said("he left Bluewater and Northwind, last year")
    assert read(english, NOTHING, [name], {})[0] == f"he left {name}, last year"


@pytest.mark.parametrize(
    ("wrote", "malaysian", "text"),
    [
        # The one that only the English reader heard lies inside the other, by its time.
        (
            "okay@0.0 mera@1.0 Nurul@1.5 Ain@1.9 Hassan@2.3 yes@3.0",
            "okay@0.0 nurul@0.6 ain@1.6 hassan@2.3 yes@3.0",
            "okay Mira Nurul Ain Hassan yes",
        ),
        (
            "okay@0.0 Nurul@0.5 Ain@0.9 Hassan@1.3 mera@1.8 yes@3.0",
            "okay@0.0 nurul@0.5 ain@1.2 hassan@2.4 yes@3.0",
            "okay Nurul Ain Hassan Mira yes",
        ),
    ],
)
def test_of_two_names_close_together_neither_is_written_over_the_other(
    wrote: str, malaysian: str, text: str
) -> None:
    names, gains = ["Mira", "Nurul Ain Hassan"], {"mera = Mira": -1.0}
    assert read(said(wrote), heard(malaysian), names, gains) == (text, text)


def test_no_word_comes_inside_a_name() -> None:
    # The English reader heard it over a longer moment than the words beside it were said in.
    malaysian = heard("dia@0.0 kerja@0.4 contoh@0.8 logistik@1.2 datang@1.8 ya@2.6 esok@3.4 pagi@4.0")
    names, gains = Names(["Contoh Logistik"]), {"contour logistic = Contoh Logistik": -1.0}
    for ends in (2.4, 3.2):
        english = said(f"she@0.0 contour@1.0 logistic@{ends} yes@4.0")
        named = partial(with_names, names=names, likelier=Sound(english, gains))
        got = with_malay_and_chinese(english, malaysian, named)
        assert got == "dia kerja Contoh Logistik datang ya esok pagi"
