"""The Malay and Chinese words said in an English call (dictation/mixed.py):
whose words stand where, with stand-in answers of the two readers. Numbers
are in test_dictation_mixed_numbers.py."""

from __future__ import annotations

import pytest

from hiringplug_ai.dictation.malay_words import maybe, surely
from hiringplug_ai.dictation.mixed import with_malay_and_chinese

from .two_readers import Said, said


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
    long = said("sire knack bear hanty@1.1 and then I will send you my resume by Friday okay")
    assert with_malay_and_chinese(long, said("saya nak berhenti kerja")) == (
        "saya nak berhenti kerja and then I will send you my resume by Friday okay"
    )


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        # Between two Malay or Chinese words, and before the first of them.
        (
            "okay@0.6 no@2 I don't want six months, I want one month notice then@6",
            "挺@0.6 好@6.1",
            "挺 no I don't want six months, I want one month notice 好",
        ),
        (
            "and I remember the restaurant is quite nice ones. I@14 a reference city",
            "aiya@12 reference@14.8 city 有点 远",
            "and I remember the restaurant is quite nice ones. aiya I a reference city 有点远",
        ),
        # Heard less surely: noise, made into words.
        ("oh@0.6 na~-0.9@2 fur~-0.9 go@6", "挺@0.6 好@6", "挺好"),
    ],
)
def test_what_was_said_in_english_while_the_other_was_silent_stands(
    english: str, malaysian: str, want: str
) -> None:
    assert with_malay_and_chinese(said(english), said(malaysian)) == want


def test_a_not_the_english_reader_was_sure_of_is_never_lost() -> None:
    malaysian = said("travel ban 还@0.9 有@1.2 wait@1.8 for it")
    sure = said("travel band hi@0.8 I@1 can't~-0.01@1.3 wait@1.8 for it")
    assert with_malay_and_chinese(sure, malaysian) == "travel band 还有 can't wait for it"
    # Unsure of it ("not" for "notis"), or the other has one of its own: it goes.
    unsure = said("not~-0.2 is sire three months")
    assert with_malay_and_chinese(unsure, said("notis saya three months")) == "notis saya three months"
    tak = said("but I cannot~-0.01 go there")
    assert with_malay_and_chinese(tak, said("but I tak go there")) == "but I tak go there"


def test_malay_and_chinese_that_nobody_said_stay_out() -> None:
    clear = said("now on the counter")
    assert with_malay_and_chinese(clear, said("now 到~-1.3 counter@1.2")) == "now on the counter"
    assert with_malay_and_chinese(clear, said("now 到~-0.4 counter@1.2")) == "now 到 the counter"
    # "Ya ya" is said in English too.
    assert with_malay_and_chinese(said("yeah, yeah, yeah"), said("ya ya")) == "yeah, yeah, yeah"
    assert with_malay_and_chinese(said("yeah, yeah, sir can"), said("ya, ya, saya kan")) == "ya, ya, saya kan"


def test_an_english_word_the_other_split_in_two_goes_out_with_the_malay() -> None:
    english = said("Farasada@0.2 except@1.1~-0.4 the offer")
    malaysian = said("Farah@0.2 sudah@0.6 accept@1.1 the offer")
    assert with_malay_and_chinese(english, malaysian) == "Farah sudah accept the offer"


def test_chinese_is_written_without_spaces_and_stretches_keep_their_order() -> None:
    english = said("the go to is very far but I like it so then she lah")
    malaysian = said("the 公司 is very far but I like it so 薪水 lah")
    assert with_malay_and_chinese(english, malaysian) == "the 公司 is very far but I like it so 薪水 lah"


def test_the_same_word_far_apart_is_not_the_same_place() -> None:
    english = said("yes yes I took a@1.3 pinch@6 yes@8")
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
