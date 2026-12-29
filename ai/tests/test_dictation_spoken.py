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
    # An address is Malay words in an English sentence.
    malaysian = said("my house is at lorong cempaka dua")
    english = "my house is at Lauren champ acca dua"
    assert whose(said(english, -0.4), malaysian).text == "my house is at lorong cempaka dua"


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


@pytest.mark.parametrize(
    "malaysian",
    [
        "we need a fintech record who does pharma onsite and crm",  # written by both
        "we need a fin tek record who does farma onsite and crm",  # spelt its own way
    ],
)
def test_words_of_the_trade_do_not_make_english_malay(malaysian: str) -> None:
    """In no dictionary, they were taken for Malay, and "recruiter" came out as "record"."""
    english = "we need a fintech recruiter who does pharma onsite and crm"
    got = whose(said(english, -0.3), said(malaysian, -0.3))
    assert (got.text, got.foreign) == (english, False)
    malay = said("kita need seorang fintech recruiter yang buat pharma onsite", -0.3)
    noise = said("key ta need sir rang fintech recruiter young boo at pharma onsite", -0.5)
    assert whose(noise, malay).text == "kita need seorang fintech recruiter yang buat pharma onsite"


@pytest.mark.parametrize("in_chinese", [False, True])
def test_clear_english_the_malaysian_reader_misspelt_is_not_malay(in_chinese: bool) -> None:
    """Nearly every word of a short answer is in no list as that one spells
    it: with none that is surely Malay, the English reader's stand, if sure."""
    for clear, misspelt in (
        ("Kubernetes, Terraform, Ansible", "kubernetis terafom ansibel"),
        ("Okay, sounds good.", "oke saun gud"),
    ):
        got = whose(said(clear, -0.05), said(misspelt, -0.3), always=in_chinese)
        assert (got.text, got.foreign) == (clear, False)
    # The English one guessed: another language, as near as the Malaysian one comes to it.
    assert whose(said("Sam go yet", -0.9), said("sam ko yuet", -0.4)).text == "sam ko yuet"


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


def test_a_short_answer_in_a_chinese_call_is_the_chinese_readers() -> None:
    """In Cantonese it is noise to both the others, too short to tell by its length."""
    noise, guesses = said("Sam go yet", -0.9), said("sam ko yuet", -0.7)
    got = whose(noise, guesses, Chinese(said("三 个 月")), always=True)
    assert (got.text, got.foreign) == ("三个月", True)
    # Not where that one guessed as well, nor where the English reader held it.
    assert whose(noise, guesses, Chinese(said("三 个 月", -0.8)), always=True).text != "三个月"
    held = said("okay sounds good", -0.2)
    assert whose(held, guesses, Chinese(said("三 个 月")), always=True).text == "okay sounds good"


def test_the_english_in_between_is_the_english_readers_where_it_held_it() -> None:
    malaysian = said("我 的 老板 很 不 好 所以 我 想 走")
    chinese = Chinese(said("我 的 老板 very@1.6 stric notis@2.4 所以@3 我 想 走"))
    held = said("war dee~-0.9 very@1.6 strict notice@2.4 sore@3~-0.9 yee~-0.9", -0.1)
    assert whose(held, malaysian, chinese).text == "我的老板 very strict notice 所以我想走"
    for unsure in (said("very@1.6 strict notice@2.4", -0.6), said("a@1.6", -0.1), said("")):
        assert whose(unsure, malaysian, chinese).text == "我的老板 very stric notis 所以我想走"


def test_english_the_chinese_reader_wrote_nothing_for_is_the_english_readers() -> None:
    """It writes nothing for much of the English beside its own words."""
    words = said("我 现在 在 做@2.8 了 三 年", -0.05)
    noise = "war@0~-0.9 sen@0.4~-0.9 sigh@1~-0.9 {} sore@2.8~-0.9 sun@3.6~-0.9"
    for likely, text in (
        (-0.03, "我现在在 Northwind Singapore 做了三年"),
        (-0.6, f"我现在在{COMMA}做了三年"),  # it guessed
    ):
        there = f"Northwind@1.7~{likely} Singapore@2.1~{likely}"
        got = whose(said(noise.format(there)), words, Chinese(words), always=True)
        assert (got.text, got.foreign) == (text, True)
    # Not what it made of the Chinese right before and after, nor a sound alone.
    there = "eye@1.5~-0.9 Northwind@1.8~-0.03 zoe@2.3~-0.9"
    assert whose(said(noise.format(there)), words, Chinese(words)).text == "我现在在 Northwind 做了三年"
    assert whose(said(noise.format("uh@1.8~-0.03")), words, Chinese(words)).text == f"我现在在{COMMA}做了三年"


def test_english_before_and_after_the_chinese_is_not_lost() -> None:
    words = said("我@1.6 下 个 月 可以 开始", -0.05)
    english = said("Yes@0.4 sure@0.8 war@1.6~-0.9 sir@2~-0.9 thank@5.2 you@5.6", -0.03)
    assert whose(english, words, Chinese(words)).text == "Yes sure 我下个月可以开始 thank you"


def test_english_in_a_pause_of_a_passage_is_not_lost_nor_the_passage_for_it() -> None:
    malaysian = said("I told him 我 在 那 then@6.4 he said okay")
    chinese = Chinese(said("I to him 我@1.2 而家 喺 度@5.2 做嘢 then@6.4 he", -0.05))
    english = said("I told him work@2.8 at@3.2 Northwind@3.6 since@4 March@4.4 then@6.4 he said okay", -0.05)
    text = "I told him 我而家喺 work at Northwind since March 度做嘢 then he said okay"
    assert whose(english, malaysian, chinese).text == text


def test_english_beside_much_chinese_is_the_english_readers_where_it_was_surer() -> None:
    """Of a stretch mostly Chinese the Malaysian reader's words stand, its English with them."""
    malaysian = said("公司 给 了 我 fifty@2 pieces of coal~-0.9 然后@4 我 就 走 了")
    chinese = Chinese(said("公司 给 了 我 fifty@2~-0.9 pies~-0.9 of~-0.9 good~-0.9 然后@4 我 就 走 了"))
    for likely, last in ((-0.02, "gold"), (-0.7, "coal")):
        got = whose(said("fifty@2 pieces of gold", likely), malaysian, chinese)
        assert (got.text, got.foreign) == (f"公司给了我 fifty pieces of {last} 然后我就走了", True)


def test_english_the_malaysian_reader_took_for_chinese_is_the_english_readers() -> None:
    """As read: "So your expected is fifteen thousand six hundred and ten" was
    所有在地里早 15,600 足 10, with Chinese after it."""
    english = said(
        "So@0.3 your~-0.6 expected is fifteen@1.5 thousand@1.9 six@2.2 hundred@2.5 and@2.7 ten@2.9", -0.03
    )
    malaysian = said(
        "所@0.4 有@0.6 在@0.8 地@1 里@1.2 sifting@1.4 早@1.9 足@2 itz@2.2 因为@6.7 我 下 个 月 要 走~-0.1",
        -0.7,
    )
    after = "因@6.8 为 我 下 个 月 要 走"
    chinese = Chinese(said(f"soyour@0.4~-1 expected@0.8 is fifteen@1.6~-0.5 thousand@2 {after}", -0.1))
    text = "So your expected is fifteen thousand six hundred and ten 因为我下个月要走"
    assert whose(english, malaysian, chinese).text == text
    # The Chinese reader heard some there too, or the English one was guessing: it stays.
    heard = Chinese(said(f"所@0.4 有@0.6 在@0.8 地@1 里@1.2 fifteen@1.6~-0.5 thousand@2 {after}", -0.1))
    assert "所有在地里" in whose(english, malaysian, heard).text
    guessed = said("So@0.3 your expected is fifteen@1.5 thousand@1.9", -0.9)
    assert "所有在地里" in whose(guessed, malaysian, chinese).text


def test_a_number_longer_than_its_place_is_not_written_twice() -> None:
    """Put in whole where the Malaysian reader wrote one short word for it, it
    goes on past the character after that word."""
    english = said("fifteen@1.5 thousand@1.9 six@2.2 hundred@2.5 and@2.7 ten@2.9", -0.01)
    malaysian = said("sifting@1.4~-0.7 足@2~-0.4 itz@2.9~-1 因为@6.7 我 下 个 月 要 走", -0.1)
    chinese = Chinese(said("fifteen@1.6~-0.5 足@2 ten@3~-0.5 因@6.8 为 我 下 个 月 要 走", -0.1))
    got = whose(english, malaysian, chinese).text
    assert (got.count("six hundred"), got.count("fifteen")) == (1, 1), got


def test_what_was_heard_at_a_short_character_is_not_written_on_both_its_sides() -> None:
    malaysian = said("我 的 哎取 的@1.2 慢呢之@1.32 很@2.6 不 好 所以 我 想 走")
    chinese = Chinese(said("我 的 HR@0.8 的@1.2 manager@1.32 很@1.8 不 好 所以 我 想 走"))
    held = said("war~-0.9 dee~-0.9 HR@0.8 the@1.2 manager@1.32 hen@1.8~-0.9", -0.1)
    assert whose(held, malaysian, chinese).text == "我的 HR 的 manager 很不好所以我想走"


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


def test_the_chinese_reader_is_asked_where_the_others_wrote_hardly_anything() -> None:
    """As read: ten seconds of Cantonese, with an English "for the boy" in the
    middle and noise the English reader held here and there, were "内给", and
    were left to Whisper."""
    once = "They@{}~-0.9 gagots~-0.9 ito~-0.7 build~-0.1 up~-0.4 undo~-0.2 Osen~-0.9 gong~-0.5 see~-0.2 "
    noise = said(once.format(0.2) + "for@4.8~-0.4 the~-0.1 boy~-0.1 " + once.format(6.4))
    cantonese = "呢 几 个 字 都 表 达 唔 到 我 想 讲"
    chinese = Chinese(said(f"{cantonese} 呢@6.4 几 个 字 都 表 达 唔 到 我 想 讲", -0.05))
    got = whose(noise, said("内 给", -0.4), chinese)
    assert (chinese.asked, got.foreign) == (1, True)
    assert got.text.startswith("呢几个字都表达唔到我想讲")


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


def test_what_the_english_reader_was_sure_of_right_beside_a_passage_is_not_lost_for_it() -> None:
    """The Chinese reader wrote nothing for it: "not now" came out as "now"."""
    noise = "wore@1.1~-0.8 dee~-0.8 gong~-0.8"
    malaysian = said("I told him to@0.95 我@1.1 的@1.3 公@1.5 司@1.7 not@2.4 now@2.6 he@2.8 said okay")
    chinese = Chinese(said("I@0 to him 我@1.1 的@1.3 公@1.5 司@1.7 很@1.9 远@2.1 he@2.82", -0.05))
    for sure, words in ((-0.02, "I told him to 我的公司很远 not now he said okay"), (-0.6, None)):
        english = said(
            f"I told@0.3 him@0.6 to@0.95~{sure} {noise} not@2.38~{sure} now@2.58~-0.02 he@2.8 said okay", -0.1
        )
        text = whose(english, malaysian, chinese).text
        assert text == (words or "I told him 我的公司很远 now he said okay"), "but not one it guessed at"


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
