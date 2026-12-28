"""Whose words stand for a stretch of speech (dictation/spoken.py), with
stand-in answers of the three readers. How the Malaysian one's words come into
an English call is in test_dictation_mixed.py."""

from __future__ import annotations

import pytest

from hiringplug_ai.dictation.mixed_words import COMMA
from hiringplug_ai.dictation.spoken import Spoken, spoken

from .two_readers import Said, said


class Chinese:
    """The Chinese reader: its answer, and how often it was asked."""

    def __init__(self, answer: Said | None = None) -> None:
        self.answer, self.asked = answer, 0

    def __call__(self) -> Said | None:
        self.asked += 1
        return self.answer


def whose(english: Said, malaysian: Said, chinese: Chinese | None = None, *, always: bool = False) -> Spoken:
    seconds = max([0.0, *english.timestamps, *malaysian.timestamps]) + 0.4
    return spoken(english, malaysian, seconds, ask=chinese or Chinese(), always=always)


def test_malay_is_the_malaysian_readers_alone() -> None:
    chinese = Chinese(said("我 不 知道"))
    got = whose(said("sire knack cute tea ace oak la", -0.5), said("saya nak cuti esok la"), chinese)
    assert (got.text, got.foreign, chinese.asked) == ("saya nak cuti esok la", True, 0)
    # The English one held an amount nobody said ("dua ribu").
    got = whose(said("guy jee 2,000 rib boo"), said("gaji saya dua ribu"))
    assert got.text == "gaji saya dua ribu"


def test_a_figure_is_as_many_words_as_it_takes_to_say_it() -> None:
    english = "guy jee sam bee land rib oh do a rat sir bull"
    malaysian = said("gaji RM9,270@0.8 sebulan@4.0")
    for likely in (-0.5, -0.2):  # "sembilan ribu dua ratus tujuh puluh"
        assert whose(said(english, likely), malaysian).text == "gaji RM9,270 sebulan"


def test_what_the_malaysian_reader_wrote_nothing_for_is_kept_when_the_other_was_sure() -> None:
    malaysian = said("saya nak cuti esok")
    around = "sire~-0.6 knack~-0.6 cute~-0.6 tea~-0.6 then@2.4 two weeks notice"
    assert whose(said(around, -0.1), malaysian).text == "saya nak cuti esok then two weeks notice"
    assert whose(said(around, -0.5), malaysian).text == "saya nak cuti esok", "made up in the silence after"
    # A sound; the end of its last word; that word again.
    for little in ("uh@2.4 uh@3.4", "oak@1.9~-0.2", "esok@2.0 esok@3.0"):
        assert whose(said(f"sire~-0.9 {little}", -0.1), malaysian).text == "saya nak cuti esok"
    assert whose(said("sire~-0.9 twelve@1.9", -0.1), malaysian).text == "saya nak cuti esok twelve"
    first = said("Dana@0 here so@1.2~-0.6 knack~-0.6 cute~-0.6", -0.1)
    assert whose(first, said("saya@1.2 nak cuti")).text == "Dana here saya nak cuti"
    between = said("sire~-0.6 George@0.9 Lim knack@2.4~-0.6", -0.1)
    assert whose(between, said("saya nak@2.4 cuti")).text == "saya George Lim nak cuti"


def test_a_stretch_partly_malay_is_the_malaysian_readers_where_the_other_was_guessing() -> None:
    malaysian = said("I think saya nak cuti next month and then")
    english = "I think sire knack cute necks month ant den"
    assert whose(said(english, -0.4), malaysian).text == "I think saya nak cuti next month and then"
    assert whose(said(english, -0.1), malaysian).text == "I think saya nak cuti necks month ant den"
    # But a figure the English one was sure of is never lost for it.
    malaysian = said("my salary now is gaji pokok RM7,500 a month")
    english = "my salary now is guy jee RM8,500~-0.05 a month"
    assert whose(said(english, -0.4), malaysian).text == "my salary now is gaji pokok RM8,500 a month"


@pytest.mark.parametrize(
    "malaysian",
    [
        "I live in Petaling Jaya near Shah Alam",  # towns
        "ya ya okay la 2019 la",  # said in English too
        "saya",
        "saya nak",  # and was silent for the rest
    ],
)
def test_what_shows_no_malay_leaves_the_english_reader_its_words(malaysian: str) -> None:
    english = said("I live in Petaling Jaya near Shah Alam since 2019 okay", -0.5)
    assert not whose(english, said(malaysian)).foreign


def test_chinese_is_the_chinese_readers_with_a_comma_where_it_paused() -> None:
    malaysian = said("我 现在 的 公司 很 远")
    chinese = Chinese(said("我 现在 的 公司 很 远 所以@4 想 换"))
    got = whose(said("war seen sigh the gong see", -0.9), malaysian, chinese)
    assert (got.text, got.foreign, chinese.asked) == (f"我现在的公司很远{COMMA}所以想换", True, 1)
    # No comma inside a number; and what it only guessed at is noise.
    chinese = Chinese(said("我 的 薪水 是 一万 两@4 千"))
    assert whose(said("", -0.9), malaysian, chinese).text == "我的薪水是一万两千"
    noise = Chinese(said("我 现在 的 公司 很 远 所以@4 想 换", -1.2))
    assert whose(said("", -0.9), malaysian, noise).text == "我现在的公司很远"


def test_the_english_in_between_is_the_english_readers_where_it_held_it() -> None:
    malaysian = said("我 的 老板 很 不 好 所以 我 想 走")
    chinese = Chinese(said("我 的 老板 very@1.6 stric notis@2.4 所以@3 我 想 走"))
    held = said("war dee~-0.9 very@1.6 strict notice@2.4 sore@3~-0.9 yee~-0.9", -0.1)
    assert whose(held, malaysian, chinese).text == "我的老板 very strict notice 所以我想走"
    for unsure in (said("very@1.6 strict notice@2.4", -0.6), said("a@1.6", -0.1), said("")):
        assert whose(unsure, malaysian, chinese).text == "我的老板 very stric notis 所以我想走"


def test_cantonese_is_heard_where_neither_of_the_others_knew_a_word() -> None:
    cantonese = "我 而家 喺 度 做嘢 但系 好 远"
    noise, guesses = said("no ye guy hey dough joe yeah", -0.6), said("no ini kai hai do", -0.8)
    chinese = Chinese(said(cantonese))
    got = whose(noise, guesses, chinese)
    assert (got.text, got.foreign, chinese.asked) == ("我而家喺度做嘢但系好远", True, 1)
    # The Malaysian one held some Chinese of its own: the characters show whose it is.
    guesses = said("我 易 加 hai~-0.4 do~-0.4 zo ye dan", -0.4)
    assert whose(noise, guesses, Chinese(said(cantonese))).text == "我而家喺度做嘢但系好远"
    assert not whose(noise, said("no ini kai", -0.8), Chinese(None)).foreign, "it is not there"


def test_clear_english_costs_nothing_more_and_a_call_set_to_chinese_is_always_asked_about() -> None:
    text = "I can start next month if they pay me more"
    for always, asked in ((False, 0), (True, 1)):
        chinese = Chinese(said("I can star nex mon if they pay me mo"))
        got = whose(said(text), said("I can start nex month if they pay me"), chinese, always=always)
        assert (got.text, got.foreign, chinese.asked) == (text, False, asked)


def test_a_passage_of_chinese_is_put_in_where_it_was_said() -> None:
    english = said("I told him wore~-0.8 dee~-0.8 gong~-0.8 see~-0.8 then@4 he said okay")
    malaysian = said("I told him 我 的 公司 then@4 he said okay")
    chinese = Chinese(said("I to him 我@1.2 的 公司 很 远 den@4 he"))
    got = whose(english, malaysian, chinese)
    assert (got.text, got.foreign, chinese.asked) == ("I told him 我的公司很远 then he said okay", True, 1)
    noise = Chinese(said("I to him 我@1.2 的 公司 很 远 den@4 he", -0.7))
    assert whose(english, malaysian, noise).text == "I told him 我的公司 then he said okay"
    # Nor where the English reader held what it wrote there.
    clear = said("I told him the firm is far then@4 he said okay")
    got = whose(clear, said("I told him the firm is far then@4 he"), chinese, always=True)
    assert (got.text, got.foreign) == ("I told him the firm is far then he said okay", False)


def test_in_malay_too() -> None:
    malaysian = said("saya kata kepada dia 我 的 公司 lepas@4 itu dia pergi")
    chinese = Chinese(said("我@1.6 的 公司 很 远", -0.2))
    got = whose(said("sire cut a", -0.7), malaysian, chinese)
    assert got.text == "saya kata kepada dia 我的公司很远 lepas itu dia pergi"


def test_mandarin_with_english_in_it_stays_the_malaysian_readers_where_it_was_as_sure() -> None:
    both = "so I told him 我 的 boss 说 okay 可以 then@5 he left"
    chinese = Chinese(said("我@1.6 的 波士 说 哦 可以 吧", -0.3))
    english = said("so I told him war~-0.9 dee~-0.9 then@5 he left")
    assert whose(english, said(both), chinese).text == "so I told him 我的 boss 说 okay 可以 then he left"
    less = both.replace("boss", "boss~-0.9").replace("okay", "okay~-0.9").replace("可以", "可以~-0.9")
    assert whose(english, said(less), chinese).text == "so I told him 我的波士说哦可以吧 then he left"


def test_a_rude_word_only_the_chinese_reader_wrote_is_not_written() -> None:
    malaysian = said("我 的 老板 很 不 好 所以 我 想 走")
    chinese = Chinese(said("我 的 老板 fucking@1.6 所以@3 我 想 走"))
    assert whose(said("talking@1.6", -0.9), malaysian, chinese).text == "我的老板 talking 所以我想走"


def test_nothing_heard_is_nothing_said() -> None:
    assert whose(said(""), said("")) == Spoken([])
    assert whose(said(""), said(""), Chinese(said("")), always=True) == Spoken([])
