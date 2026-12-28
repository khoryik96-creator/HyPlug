"""The small readers beside the English one, in threads of their own where
processors are free (dictation/parakeet.py): the words come sooner, and are
the same. With stand-ins for the models."""

from __future__ import annotations

import logging
import threading

import numpy as np
import pytest

from hiringplug_ai.dictation import parakeet
from hiringplug_ai.dictation.once import Once, Stopped

from .test_dictation_languages import MALAY, NOISE, chinese
from .test_dictation_parakeet import Model, Said, reader, sound, spoken

CLEAR = spoken("I can start next month okay", -0.01)
DOUBT = spoken("I can start nest month okay", -0.9)  # the Malaysian one knew none of it


class Together(Model):
    """Reads only while the other one does: each waits for the other to begin."""

    def __init__(self, answer: Said, both: threading.Barrier) -> None:
        super().__init__(answer)
        self.both = both

    def __call__(self, audio: np.ndarray) -> Said:
        self.both.wait()
        return super().__call__(audio)


class Early(Model):
    """Reads until it is told to stop; the next time to its end."""

    def __init__(self, answer: Said) -> None:
        super().__init__(answer)
        self.began, self.told = threading.Event(), threading.Event()

    def __call__(self, audio: np.ndarray) -> Said:
        self.began.set()
        if not self.told.is_set():
            assert self.told.wait(5), "it was waited for"
            raise Stopped
        return super().__call__(audio)

    def stop(self) -> None:
        if self.began.is_set():  # else there is nothing to stop yet
            self.told.set()


class After(Model):
    """Reads only once another has begun."""

    def __init__(self, answer: Said, other: Early) -> None:
        super().__init__(answer)
        self.other = other

    def __call__(self, audio: np.ndarray) -> Said:
        assert self.other.began.wait(5), "it begins before this one is done"
        return super().__call__(audio)


@pytest.mark.parametrize("language", ["en", "ms", "zh"])
def test_the_malaysian_one_reads_while_the_english_one_does(language: str) -> None:
    both = threading.Barrier(2, timeout=5)
    english, small, zh = Together(CLEAR, both), Together(CLEAR, both), Model(CLEAR)
    fast = reader(english, malaysian=small, chinese=zh, spare=lambda: 1)
    assert fast.read(sound(2), language=language).text == "I can start next month okay"
    assert (english.seconds, small.seconds) == ([2], [2]), "each once"


@pytest.mark.parametrize("language", ["en", "zh"])
def test_with_two_processors_free_all_three_read_at_the_same_time(language: str) -> None:
    three = threading.Barrier(3, timeout=5)
    heard = NOISE, DOUBT, chinese("我 现在 的 公司 很 远")
    models = [Together(said, three) for said in heard]
    fast = reader(models[0], malaysian=models[1], chinese=models[2], spare=lambda: 2)
    assert fast.read(sound(3), language=language).text == "我现在的公司很远"
    assert [m.seconds for m in models] == [[3], [3], [3]], "each once"


@pytest.mark.parametrize("language", ["en", "ms", "zh"])
@pytest.mark.parametrize(
    ("english", "malaysian", "zh"),
    [
        (CLEAR, CLEAR, chinese("I can star nex mon okay")),
        (NOISE, MALAY, chinese("s nak q t")),
        (NOISE, DOUBT, chinese("薪水 是 一万两千五百块")),
        (NOISE, RuntimeError("onnxruntime"), chinese("我 现在 的 公司 很 远")),
        (NOISE, DOUBT, RuntimeError("onnxruntime")),
    ],
)
def test_the_words_are_the_same_beside_it_as_after_it(
    english: Said, malaysian: Said | Exception, zh: Said | Exception, language: str
) -> None:
    def heard(spare: int) -> object:
        models = Model(english), Model(malaysian), Model(zh)
        fast = reader(models[0], malaysian=models[1], chinese=models[2], spare=lambda: spare)
        try:
            said: object = fast.read(sound(3), language=language)
        except parakeet.LeftToWhisper as why:  # Malay, and its reader broke
            said = str(why)
        assert all(len(m.seconds) <= 1 for m in models), "each once at most"
        return said

    assert heard(1) == heard(2) == heard(0)


@pytest.mark.parametrize(
    ("spare", "malaysian"),
    [
        (1, DOUBT),  # begun as that one may have heard Chinese: the English one is sure
        (2, CLEAR),  # begun with the others: that one shows nobody needs it
    ],
)
def test_the_chinese_one_is_stopped_when_nobody_needs_it(spare: int, malaysian: Said) -> None:
    zh = Early(chinese("我 不 知道"))
    before = threading.active_count()
    fast = reader(After(CLEAR, zh), malaysian=Model(malaysian), chinese=zh, spare=lambda: spare)
    assert fast.read(sound(2)).text == "I can start next month okay"
    assert zh.told.is_set()
    assert zh.seconds == []
    assert threading.active_count() == before, "nothing of it is left when the words are there"


def test_stopped_too_early_it_is_asked_again(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(parakeet, "may_be_chinese", lambda _heard, _seconds: False)
    zh = Early(chinese("我 现在 的 公司 很 远"))
    fast = reader(Model(NOISE), malaysian=After(DOUBT, zh), chinese=zh, spare=lambda: 2)
    assert fast.read(sound(3)).text == "我现在的公司很远"
    assert zh.seconds == [3]


def test_clear_english_with_one_processor_free_never_has_the_chinese_one_begin() -> None:
    zh = Model(chinese("我 不 知道"))
    fast = reader(Model(CLEAR), malaysian=Model(CLEAR), chinese=zh, spare=lambda: 1)
    assert fast.read(sound(2)).sure
    assert zh.seconds == []


def test_an_answer_that_makes_no_sense_is_said_once_and_costs_no_words(
    caplog: pytest.LogCaptureFixture,
) -> None:
    odd = Said("dua kata", [-0.1], [" dua", " kata"], [0.0])
    fast = reader(Model(CLEAR), malaysian=Model(odd), chinese=Model(CLEAR), spare=lambda: 2)
    assert fast.read(sound(2)).text == "I can start next month okay"
    assert [r.levelno for r in caplog.records if "put together" in r.message] == [logging.WARNING]


def test_work_that_fails_is_said_to_who_asks_and_done_again_for_the_next() -> None:
    fails = [True]

    def work() -> str:
        if fails.pop():
            raise MemoryError
        return "done"

    once = Once(work)
    with pytest.raises(MemoryError):
        once()
    fails.append(False)
    assert once() == "done"


def test_work_is_done_once_and_who_asks_meanwhile_waits_for_it() -> None:
    begun, go, did = threading.Event(), threading.Event(), []

    def work() -> str:
        begun.set()
        assert go.wait(5)
        did.append(1)
        return "done"

    once = Once(work)
    got: list[str] = []
    first = threading.Thread(target=lambda: got.append(once()))
    second = threading.Thread(target=lambda: got.append(once()))
    first.start()
    assert begun.wait(5)
    second.start()
    go.set()
    first.join()
    second.join()
    assert (got, once(), did) == (["done", "done"], "done", [1])
