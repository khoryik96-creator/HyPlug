"""Calls set to English, Malay or Chinese, read by the fast readers together
(dictation/parakeet.py), with stand-ins for their models: who is asked, what
stands, and which recording is left to Whisper. Whose words stand where is in
test_dictation_spoken.py."""

from __future__ import annotations

import pytest

from hiringplug_ai.dictation.parakeet import FAILURES, Heard, LeftToWhisper, Parakeet
from hiringplug_ai.dictation.parakeet_models import CHINESE, MALAYSIAN

from .test_dictation_parakeet import ALL, Model, Said, reader, sound, spoken
from .two_readers import said

NOISE = spoken("sire knack cute tea la bye now", -0.9)
MALAY = spoken("saya nak cuti esok la bye now")
BROKE = RuntimeError("onnxruntime")


def chinese(words: str, likely: float = -0.1) -> Said:
    answer = said(words, likely, every=0.3)
    return Said(answer.text, answer.logprobs, answer.tokens, answer.timestamps)


def three(english: Said | Exception, malaysian: Said | Exception, zh: Said | Exception) -> Parakeet:
    return reader(Model(english), malaysian=Model(malaysian), chinese=Model(zh))


def test_it_reads_a_call_in_a_language_whose_reader_is_there_and_reads_right() -> None:
    small = Model(MALAY)
    for given, there, known, reads in (
        (small, small, ALL, "en ms zh"),
        (None, small, ALL, "en zh"),
        (small, None, ALL, "en ms"),
        (small, small, ALL | {MALAYSIAN: False}, "en zh"),
        (small, small, ALL | {CHINESE: False}, "en ms"),
    ):
        fast = reader(Model(NOISE), malaysian=given, chinese=there, checked=lambda _f, _t, known=known: known)
        fast.warm()
        assert [language for language in ("en", "ms", "zh", "ta") if fast.reads(language)] == reads.split()


def test_one_that_cannot_be_loaded_leaves_its_calls_to_whisper() -> None:
    def load(_folder: object, _threads: int) -> Model:
        raise MemoryError

    fast = reader(Model(NOISE), malaysian=Model(MALAY), load_chinese=load)
    assert fast.reads("zh"), "not tried yet"
    fast.warm()
    assert (fast.usable, fast.reads("en"), fast.reads("ms"), fast.reads("zh")) == (True, True, True, False)


@pytest.mark.parametrize("language", ["en", "ms", "zh"])
def test_malay_stands_whatever_the_english_reader_made_of_it(language: str) -> None:
    fast = three(NOISE, MALAY, chinese("s nak q t"))
    assert fast.read(sound(2.4), language=language) == Heard("saya nak cuti esok la bye now", sure=True)


@pytest.mark.parametrize("language", ["en", "ms", "zh"])
def test_chinese_stands_too_with_its_numbers_as_figures(language: str) -> None:
    heard = chinese("薪水 是 一万两千五百块")
    fast = three(NOISE, spoken("ini ada sui se", -0.9), heard)
    assert fast.read(sound(3), language=language) == Heard("薪水是12,500块", sure=True)


def test_a_chinese_number_cut_in_two_stays_in_words() -> None:
    fast = three(NOISE, spoken("ini ada sui se", -0.9), chinese("薪水 是 一万两千"))
    assert fast.read(sound(3, loud=0.1), language="zh").text == "薪水是一万两千"


def test_in_a_call_set_to_chinese_its_reader_hears_everything() -> None:
    clear = spoken("I can start next month okay", -0.01)
    english, small, zh = Model(clear), Model(clear), Model(chinese("I can star nex mon okay"))
    fast = reader(english, malaysian=small, chinese=zh)
    assert fast.read(sound(2), language="zh") == Heard("I can start next month okay", sure=True)
    assert (english.seconds, small.seconds, zh.seconds) == ([2], [2], [2])
    # In an English call only where the others leave a doubt.
    quiet = Model(chinese("我 不 知道"))
    fast = reader(Model(clear), malaysian=Model(clear), chinese=quiet)
    assert fast.read(sound(2)).sure
    assert quiet.seconds == []


def test_a_recording_its_own_reader_broke_on_is_left_to_whisper(caplog: pytest.LogCaptureFixture) -> None:
    clear = spoken("I can start next month okay", -0.01)
    # Of Malay the English one makes words nobody said: they do not go along, to
    # stand when Whisper is busy. And it did not break itself.
    fast = three(NOISE, BROKE, chinese("我 不"))
    for _ in range(FAILURES + 1):
        with pytest.raises(LeftToWhisper, match="Malay"):
            fast.read(sound(2.4), language="ms")
    assert fast.usable
    assert not fast.read(sound(2.4), language="en").sure, "as in any English call without it"
    assert three(clear, BROKE, clear).read(sound(2), language="ms") == Heard(
        "I can start next month okay", sure=False
    )
    fast = three(clear, clear, BROKE)
    assert fast.read(sound(2), language="zh") == Heard("I can start next month okay", sure=False)
    assert fast.read(sound(2), language="en").sure, "that one is not needed for English"
    assert "Mandarin and Cantonese broke on a recording" in caplog.text
    # Without the Malaysian one, Chinese is read as well.
    fast = three(NOISE, BROKE, chinese("我 现在 的 公司 很 远"))
    assert fast.read(sound(3), language="zh") == Heard("我现在的公司很远", sure=True)


def test_hardly_a_word_in_a_long_piece_is_left_to_whisper() -> None:
    fast = three(spoken("the", -0.9), spoken("saya nak"), chinese("我"))
    for language in ("ms", "zh"):
        assert not fast.read(sound(12), language=language).sure


def test_when_the_words_cannot_be_put_together_the_english_ones_stand(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def breaks(*_a: object, **_kw: object) -> None:
        raise ValueError("a bug of its own")

    monkeypatch.setattr("hiringplug_ai.dictation.parakeet.spoken", breaks)
    clear = spoken("I can start next month okay", -0.01)
    fast = three(clear, clear, chinese("我"))
    assert fast.read(sound(2)) == Heard("I can start next month okay", sure=True)
    for language in ("ms", "zh"):
        assert not fast.read(sound(2), language=language).sure


def test_names_are_written_as_on_the_page_in_a_malay_call_too() -> None:
    malay = spoken("nama saya nurul ain nak cuti")
    fast = three(spoken("numb a sire nurul ain knack cute", -0.9), malay, chinese("s"))
    got = fast.read(sound(2.1), names=["Nurul Ain binti Hassan"], language="ms")
    assert got == Heard("nama saya Nurul Ain nak cuti", sure=True)


def test_silence_reaches_none_of_them() -> None:
    models = [Model(NOISE), Model(MALAY), Model(chinese("我"))]
    fast = reader(models[0], [], models[1], models[2])
    for language in ("en", "ms", "zh"):
        assert fast.read(sound(1), language=language) == Heard("", sure=True)
    assert [m.seconds for m in models] == [[], [], []]
