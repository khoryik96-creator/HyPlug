"""The Malay and Chinese words said in an English call (dictation/mixed.py):
whose words stand where, with stand-in answers of the two readers."""

from __future__ import annotations

import re
from dataclasses import dataclass

import pytest

from hiringplug_ai.dictation.malay_words import maybe, surely
from hiringplug_ai.dictation.mixed import with_malay_and_chinese

CHINESE = re.compile(r"[\u3400-\u9fff]")


@dataclass
class Said:
    """A reader's answer: a token a word (or Chinese character)."""

    text: str
    tokens: list[str]
    timestamps: list[float]
    logprobs: list[float]


def said(words: str, likely: float = -0.2, *, start: float = 0.0, every: float = 0.4) -> Said:
    """Words said one after another; "word@2.4" begins then, "word~-0.9" was that likely."""
    tokens, times, ps = [], [], []
    at = start
    for word in words.split():
        text, _, p = word.partition("~")
        text, _, when = text.partition("@")
        at = float(when) if when else at
        parts = list(text) if CHINESE.search(text) else [text]
        for n, part in enumerate(parts):
            tokens.append(part if n or CHINESE.search(part) else f" {part}")
            times.append(round(at, 2))
            ps.append(float(p) if p else likely)
            at += every
    return Said("".join(tokens).strip(), tokens, times, ps)


def test_the_malay_stretch_is_put_in_and_the_english_around_it_stands() -> None:
    english = said("after a long time I thought we could then went back")
    malaysian = said("after a long time I tak pergi kerja then went bag")
    assert with_malay_and_chinese(english, malaysian) == "after a long time I tak pergi kerja then went back"


def test_without_a_malay_or_chinese_word_the_english_reader_stands_word_for_word() -> None:
    english = said("I left because the firm was sold, yes.")
    for other in ("I left becos the farm was so", "the air was hot", ""):
        assert with_malay_and_chinese(english, said(other)) == "I left because the firm was sold, yes."
    assert with_malay_and_chinese(said(""), said("")) == ""


def test_what_only_the_malaysian_reader_heard_is_kept() -> None:
    assert with_malay_and_chinese(said(""), said("saya nak cuti")) == "saya nak cuti"
    # The English reader wrote nothing where Malay was said.
    english = said("okay thanks then@4 bye")
    malaysian = said("okay thanks nanti saya call then@4 bye")
    assert with_malay_and_chinese(english, malaysian) == "okay thanks nanti saya call then bye"


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        # Beside the Malay: the words are taken, the figure is not.
        ("so guy need five k now", "so gaji saya 0.5k now", "so gaji saya five k now"),
        ("my pay is 26,000 a month", "my gaji is 2,600 a month", "my gaji is 26,000 a month"),
        # In the middle of it: nothing is.
        ("so guy five k sire now", "so gaji 0.5k saya now", "so guy five k sire now"),
        ("the cute 26,000 day month", "the cuti 2,600 dia month", "the cute 26,000 day month"),
        # The same figure, in words and in digits.
        (
            "the gutter jaguar twenty six thousand then",
            "the gaji saya dalam 26,000 then@2.8",
            "the gaji saya dalam 26,000 then",
        ),
        # Lost altogether, or one that cannot be a figure.
        ("the cute day twelve weeks", "the cuti dia panjang weeks", "the cute day twelve weeks"),
        ("the cute big day long", "the cuti 45,0 dia long", "the cute big day long"),
        # Not sure of its own: no reason to keep it.
        ("the cute day twelve~-0.9 weeks", "the cuti dia panjang weeks", "the cuti dia panjang weeks"),
        # None heard: the other's is taken.
        ("my gadget lap and", "my gaji lapan ribu", "my gaji lapan ribu"),
    ],
)
def test_a_figure_the_english_reader_heard_is_never_replaced(english: str, malaysian: str, want: str) -> None:
    assert with_malay_and_chinese(said(english), said(malaysian)) == want


@pytest.mark.parametrize(
    ("malaysian", "want"),
    [
        ("gaji RM10, 00", "gaji RM10,000"),
        ("gaji RM8, 500", "gaji RM8,500"),
        ("gaji 45,00", "gaji 45,000"),
        ("gaji 45,00.", "gaji 45,000."),
        ("nombor 1, 2, 3", "nombor 1, 2, 3"),
        ("umur 21, 22", "umur 21, 22"),
        ("gaji 1,250, 500", "gaji 1,250, 500"),
    ],
)
def test_its_thousands_are_made_whole(malaysian: str, want: str) -> None:
    assert with_malay_and_chinese(said(""), said(f"saya punya dah {malaysian}")) == f"saya punya dah {want}"


def test_a_word_that_is_english_or_a_name_too_counts_only_beside_another() -> None:
    for word in ("air", "Wang", "hari"):
        english = said("the heir is here now")
        assert with_malay_and_chinese(english, said(f"the {word} is here now")) == "the heir is here now"
    assert with_malay_and_chinese(said("it is a baby here now"), said("it is hari ini here now")) == (
        "it is hari ini here now"
    )
    assert with_malay_and_chinese(said("it is mother lama now"), said("it is masa lama now")) == (
        "it is masa lama now"
    )


def test_a_name_both_heard_alike_is_not_made_a_malay_word() -> None:
    sure = said("I worked in Ghana~-0.01 last year")
    assert with_malay_and_chinese(sure, said("I worked in ganas last year")) == "I worked in Ghana last year"
    # Unsure of it, spelt another way, or a place here: the Malaysian reader's.
    unsure = said("I worked in Ghana~-0.3 last year")
    assert (
        with_malay_and_chinese(unsure, said("I worked in ganas last year")) == "I worked in ganas last year"
    )
    assert (
        with_malay_and_chinese(said("it was some~-0.01 that"), said("it was macam that"))
        == "it was macam that"
    )
    town = said("I live in Pataling~-0.01 Jaya")
    assert with_malay_and_chinese(town, said("I live in Petaling Jaya")) == "I live in Petaling Jaya"


def test_a_piece_mostly_malay_is_the_malaysian_readers_whole() -> None:
    english = said("sire knack bear hanty kerala may")
    malaysian = said("saya nak berhenti kerja la bye")
    assert with_malay_and_chinese(english, malaysian) == "saya nak berhenti kerja la bye"
    # Far fewer words than the English reader's: it was silent for a while.
    long = said("sire knack bear hanty and then I will send you my resume by Friday okay")
    assert with_malay_and_chinese(long, said("saya nak berhenti kerja")) == (
        "saya nak berhenti kerja and then I will send you my resume by Friday okay"
    )


def test_chinese_is_written_without_spaces_and_stretches_keep_their_order() -> None:
    english = said("the go to is very far but I like it so then she lah")
    malaysian = said("the 公司 is very far but I like it so 薪水 lah")
    assert with_malay_and_chinese(english, malaysian) == "the 公司 is very far but I like it so 薪水 lah"


def test_the_same_word_far_apart_is_not_the_same_place() -> None:
    english = said("yes yes I took a pinch@6 yes@8")
    malaysian = said("yes yes I tak faham@6 yes@8")
    assert with_malay_and_chinese(english, malaysian) == "yes yes I tak faham yes"


def test_malay_is_known_with_its_beginnings_and_endings() -> None:
    for word in (
        "tak",
        "gaji",
        "gajinya",
        "dibayar",
        "menulis",
        "pekerjaan",
        "berkerja",
        "ipoh",
        "薪水",
        "kerja's",
    ):
        assert surely(word), word
    for word in (
        "the",
        "salary",
        "manager",
        "interview",
        "notice",
        "ringgit",
        "kan",
        "lah",
        "internal",
        "period",
    ):
        assert not surely(word), word
    assert maybe("wang")
    assert not maybe("salary")
    assert not maybe("")


def test_tokens_in_parts_and_marks_make_words() -> None:
    read = Said(
        "Ga ji saya, okay?",
        [" G", "aj", "i", " saya", ",", " oka", "y", "?"],
        [0.0, 0.1, 0.2, 0.4, 0.6, 0.8, 0.9, 1.0],
        [-0.1] * 8,
    )
    assert with_malay_and_chinese(said(""), read) == "Gaji saya, okay?"


def test_an_answer_without_its_times_is_refused() -> None:
    broken = Said("saya", [" saya"], [], [-0.1])
    with pytest.raises(ValueError, match="zip"):
        with_malay_and_chinese(said("sire"), broken)
