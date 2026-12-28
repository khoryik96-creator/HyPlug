"""Reads recordings with NVIDIA's Parakeet (TDT 0.6b v2, 8-bit, on ONNX
Runtime): a twelfth to a twentieth of Whisper's work, and fewer words wrong on
English as spoken in Asia, so the words of a call come back as it is spoken,
several calls at once. It reads English only. Two small models hear the same
sound: one knows Malay, and Chinese said among other words (Scicom's Tiny
Malaysian STT Transducer), beside it always; the other Chinese (Fun-ASR-Nano's
CTC half, chinese_reader.py), where Chinese was heard, or language nobody knew,
and in a call set to Chinese always. spoken.py says whose words stand. Names
the page knows may be said come out as spelt there (names.py). A piece it made
hardly anything of, and without the small model its language needs (not there,
or it broke) any it is unsure of, it says so, and Whisper reads that piece
again (jobs/dictation_transcribe.py). Numbers written in words are made
figures (figures.py, chinese_figures.py).

One recording at a time, with up to 3 threads: at that a piece of 12 seconds
takes about one. The models (about 1.4 GB) are loaded by warm() or the first
recording, and let go after a while without use, as Whisper's is. Before
their first use a fresh process reads a known clip with each
(parakeet_check.py): one whose sums go wrong on this processor, or that stops
on it, is left off. A check that did not finish (a busy server) says nothing
about it: Whisper reads meanwhile, and the worker checks again later. Without
Parakeet Whisper reads everything, as before it was there; after FAILURES
readings in a row that broke, too. What was said is never logged.
"""

from __future__ import annotations

import contextlib
import functools
import itertools
import logging
import math
import threading
import time
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from .audio import SAMPLE_RATE
from .chinese_figures import chinese_figures
from .chinese_reader import Read
from .cpp import cpus
from .engine import garbled
from .fetch_parakeet import installed
from .figures import figures
from .mixed import Named
from .mixed_words import Tokens, text_of, words_of
from .names import Names, with_names
from .once import Once, Stopped
from .parakeet_check import CHECK_TIMEOUT_SECONDS, check_alone, check_in_fresh_process
from .parakeet_models import (
    CHINESE,
    ENGLISH,
    MALAYSIAN,
    EnglishModel,
    Load,
    Model,
    Stoppable,
    load_chinese,
    load_english,
    load_malaysian,
)
from .speech import SpeechFinder, joined
from .spoken import Spoken, may_be_chinese, spoken
from .sure import JUDGED_FROM_SECONDS, enough, sure_of, words_in

log = logging.getLogger(__name__)

__all__ = ["Checked", "FastReader", "Heard", "LeftToWhisper", "Parakeet", "alone", "installed"]

IN_ENGLISH, IN_MALAY, IN_CHINESE = "en", "ms", "zh"  # what a call is set to (DictationLanguage)
# The small one a call set to another language is not read without.
NEEDS = {IN_MALAY: MALAYSIAN, IN_CHINESE: CHINESE}
LONGEST_SECONDS = 30.0  # of speech read in one go
FAILURES = 3  # readings in a row that broke: off until the worker restarts
# At the start recordings wait for the check. One that did not finish by then
# (a busy server) is made again after these, then as often as the last, with
# more time: Whisper reads meanwhile.
CHECK_AGAIN_SECONDS = (60.0, 300.0, 1800.0)
CHECK_AGAIN_TIMEOUT_SECONDS = 600.0
# The browser cuts a recording at a pause (pieces.ts, QUIET); a loud end is
# the middle of what someone said.
QUIET = 0.015
EDGE_SECONDS = 0.1

# Which of them read right on this processor, given their folder and the
# seconds that may take; one it did not come to its end with is left out.
Checked = Callable[[Path, float], dict[str, bool]]


@dataclass(frozen=True)
class Heard:
    """What it heard (figures for numbers), and whether that stands: not when
    it made hardly anything out, or was unsure with nothing to hear another
    language by."""

    text: str
    sure: bool


class LeftToWhisper(Exception):  # noqa: N818 # what it is, not an error
    """Instead of what is said: this recording is Whisper's to read (and why)."""


class FastReader(Protocol):
    """What a job asks of the fast reader (Parakeet; in the program that only
    reads calls, call_reader.py, what stands before it)."""

    @property
    def usable(self) -> bool: ...

    def reads(self, language: str) -> bool: ...

    def read(
        self,
        audio: np.ndarray,
        began: Callable[[], None] = ...,
        names: Sequence[str] = ...,
        language: str = ...,
    ) -> Heard: ...


def threads_for(cpus: int) -> int:
    """Its threads: 3 (more gain little), one CPU left to the rest of the server."""
    return min(3, max(1, cpus - 1))


class Parakeet:
    """The fast reader, loaded when first needed and let go when idle."""

    def __init__(
        self,
        folder: Path,
        *,
        threads: int | None = None,
        idle_seconds: float = 600.0,
        clock: Callable[[], float] = time.monotonic,
        load: Callable[[Path, int], EnglishModel] = load_english,
        load_malaysian: Load | None = load_malaysian,
        load_chinese: Load | None = load_chinese,
        find: Callable[[], Callable[[np.ndarray], list[tuple[int, int]]]] = SpeechFinder,
        checked: Checked | None = None,
        spare: Callable[[], int] = lambda: 0,
    ) -> None:
        self.folder = folder
        self.threads = threads or threads_for(cpus())
        self.idle_seconds = idle_seconds
        self.usable = True  # False: its check failed, or it broke FAILURES times in a row
        # Set once checked and loaded (or found not usable): recordings are
        # taken for it only then.
        self.ready = threading.Event()
        self._clock, self._load, self._find = clock, load, find
        self._spare = spare  # how many processors are free, for threads beside the one that reads
        given = {MALAYSIAN: load_malaysian, CHINESE: load_chinese}
        self._given = {name: load for name, load in given.items() if load is not None}  # the small ones
        self._loads = dict(self._given)  # but those not there, or not known to work here
        self._checked = checked or check_in_fresh_process
        self._known: dict[str, bool] = {}  # what the checks have shown of each: right or wrong
        self._settled = False  # nothing left to check
        self._lock = threading.Lock()  # one recording at a time; guards what follows
        self._model: EnglishModel | None = None
        self._small: dict[str, Model] = {}
        self._speech: Callable[[np.ndarray], list[tuple[int, int]]] | None = None
        self._used = 0.0
        self._broke = 0

    @property
    def loaded(self) -> bool:
        return self._model is not None

    @property
    def settled(self) -> bool:
        """Whether nothing is left to check: usable then says how it is."""
        return self._settled

    @property
    def reads_right(self) -> bool:
        """Whether the English one read right in its check here. One that is
        not usable all the same could not be loaded (no memory just then)."""
        return bool(self._known.get(ENGLISH))

    @property
    def could_not_load(self) -> bool:
        """Whether only that keeps it from being used: worth trying again, as
        one that broke FAILURES times in a row is not."""
        return self.reads_right and not self.usable and self._broke < FAILURES

    @property
    def whole(self) -> bool:
        """Whether the small ones that read right in their check are loaded too."""
        return all(name in self._small or not self._known.get(name) for name in self._given)

    def reads(self, language: str) -> bool:
        """Whether it can read a call set to that language here."""
        return language == IN_ENGLISH or NEEDS.get(language) in self._loads

    def warm(self, timeout: float = CHECK_TIMEOUT_SECONDS) -> None:
        """Checks them on this processor, then loads them (the worker's
        start). Where a check did not finish, Whisper reads for the English
        one, and a small one's words are left out, until check_again."""
        try:
            self._known |= self._checked(self.folder, timeout)
            right = self._known.get(ENGLISH)
            self._settled = right is False or all(name in self._known for name in (ENGLISH, *self._given))
            if not right:
                self.usable = False
                log.warning(
                    "the fast English reader's check did not finish: Whisper reads until it is made again"
                    if right is None
                    else "the fast English reader failed its check on this processor: Whisper reads all"
                )
                return
            self._loads = {name: load for name, load in self._given.items() if self._known.get(name)}
            for name in self._given.keys() - self._loads.keys():
                log.warning(
                    "the check of the reader of %s did not finish: to be made again"
                    if name not in self._known
                    else "the reader of %s is not there or failed its check: off",
                    name,
                )
            started = self._clock()
            with self._lock:
                self._get_model()
                self.usable = self._broke < FAILURES
            log.info(
                "fast English reader loaded",
                extra={
                    "duration_ms": int((self._clock() - started) * 1000),
                    "threads": self.threads,
                    "beside": sorted(self._small),
                },
            )
        except Exception:
            self.usable, self._settled = False, True
            log.exception("the fast English reader could not be loaded: Whisper reads all")
        finally:
            self.ready.set()

    def check_again(self, stop: threading.Event, waits: Sequence[float] = CHECK_AGAIN_SECONDS) -> None:
        """Makes the check again until it has finished, or stop is set. One
        that was only slow says nothing against a reader; one that read wrong,
        or stopped on this processor, is not asked again."""
        after = itertools.chain(waits, itertools.repeat(waits[-1]))
        while not self._settled and not stop.wait(next(after)):
            self.warm(CHECK_AGAIN_TIMEOUT_SECONDS)

    def _get_model(self) -> EnglishModel:
        # Loaded by warm() or a dictation slot, never one of the slots that
        # run lower: their threads keep the priority of the thread that made them.
        if self._speech is None:
            self._speech = self._find()
        if self._model is None:
            self._model = self._load(self.folder, self.threads)
        for name in self._loads.keys() - self._small.keys():
            try:
                self._small[name] = self._loads[name](self.folder, self.threads)
            except Exception:
                del self._loads[name]
                log.exception("the reader of %s could not be loaded: off", name)
        self._used = self._clock()
        return self._model

    def read(
        self,
        audio: np.ndarray,
        began: Callable[[], None] = lambda: None,
        names: Sequence[str] = (),
        language: str = IN_ENGLISH,
    ) -> Heard:
        """What is said in the recording (nothing said: no words, surely).
        began is called when its turn comes; names may be said in it; language
        is what the call is set to. LeftToWhisper: the reader that language
        needs broke on it. Any other exception: it broke."""
        with self._lock:
            began()
            try:
                heard = self._read(audio, Names(names), language)
            except LeftToWhisper:  # the English one did not break
                raise
            except Exception:
                self._broke += 1
                if self._broke >= FAILURES:
                    self.usable = False
                    self._forget()
                    log.warning("the fast English reader broke %d times in a row: off", FAILURES)
                raise
            finally:
                self._used = self._clock()
            self._broke = 0
            return heard

    def _read(self, audio: np.ndarray, names: Names, language: str) -> Heard:
        audio = audio.astype(np.float32)
        model = self._get_model()
        assert self._speech is not None  # noqa: S101 # _get_model made it
        words: list[str] = []
        sure = True
        for parts in joined(self._speech(audio), LONGEST_SECONDS):
            speech = np.concatenate([audio[a:b] for a, b in parts])
            text, stands = self._said_in(speech, model, names, language)
            sure = sure and stands
            if text:
                words.append(text)
        edge = int(EDGE_SECONDS * SAMPLE_RATE)
        cut_start, cut_end = _loud(audio[:edge]), _loud(audio[-edge:])
        text = figures(" ".join(words), cut_start=cut_start, cut_end=cut_end)
        return Heard(chinese_figures(text, cut_start=cut_start, cut_end=cut_end), sure)

    def _said_in(
        self, speech: np.ndarray, model: EnglishModel, names: Names, language: str
    ) -> tuple[str, bool]:
        """What was said in up to LONGEST_SECONDS of speech, and whether that stands."""
        seconds, in_chinese = len(speech) / SAMPLE_RATE, language == IN_CHINESE
        small = Once(lambda: self._heard_by(MALAYSIAN, speech))
        ask = Once(lambda: self._heard_by(CHINESE, speech))

        def small_first() -> None:
            heard = small()
            if in_chinese or (heard and may_be_chinese(heard, seconds)):
                ask.begin()
            else:
                self._stop_early()

        with self._beside(small_first, ask.begin):
            got = model(speech)
            named: Named = functools.partial(with_names, names=names, likelier=got.likelier)
            said = self._put_together(got, small(), seconds, named, ask, always=in_chinese)
        if said is None:
            text = text_of(named(words_of(got), [])[0]) if names.all else got.text.strip()
            held = sure_of(text, got.logprobs or [], seconds)
            if language != IN_ENGLISH and not held:
                # Words and amounts nobody said: they must not stand when Whisper is busy.
                raise LeftToWhisper(f"the reader of {NEEDS[language]} broke on it")
            return text, language == IN_ENGLISH and held
        text = said.text
        if in_chinese and not said.foreign:  # English, unless the Chinese reader broke
            return text, ask() is not None and sure_of(text, got.logprobs or [], seconds)
        # Whisper, asked again, was right no more often, but where hardly anything was made out.
        heard = said.foreign or words_in(got.text) > 0 or seconds < JUDGED_FROM_SECONDS
        return text, heard and enough(text, seconds) and not garbled(text)

    def _put_together(
        self,
        english: Tokens,
        malaysian: Tokens | None,
        seconds: float,
        named: Named,
        ask: Callable[[], Tokens | None],
        *,
        always: bool,
    ) -> Spoken | None:
        """What they all made of the speech; None: the English reader is by itself."""
        if malaysian is None:
            if not always:
                return None
            malaysian = Read()
        try:
            return spoken(english, malaysian, seconds, names=named, ask=ask, always=always)
        except Exception:  # its own error, never the words heard
            log.warning("what the readers heard could not be put together", exc_info=True)
            return None

    def _heard_by(self, name: str, speech: np.ndarray) -> Tokens | None:
        """What that small one makes of the speech; None: it is not there, or broke."""
        reader = self._small.get(name)
        if reader is None:
            return None
        try:
            return reader(speech)
        except Stopped:
            raise
        except Exception:  # its own error, never the words heard
            log.warning("the reader of %s broke on a recording", name, exc_info=True)
            return None

    @contextlib.contextmanager
    def _beside(self, *work: Callable[[], None]) -> Iterator[None]:
        """While the English one reads, a thread for each processor that is
        free begins with what the small ones will be asked for: the same
        words, a quarter sooner. One processor: the Malaysian one, which shows
        early whether the Chinese one is needed. Two: that one from the start
        too, stopped as soon as it is not."""

        def quietly(one: Callable[[], None]) -> None:
            with contextlib.suppress(Exception):  # said where it is asked for
                one()

        helpers = [
            threading.Thread(target=quietly, args=(one,), daemon=True) for one in work[: self._spare()]
        ]
        for helper in helpers:
            helper.start()
        try:
            yield
        finally:
            for helper in helpers:
                while helper.is_alive():  # with what nobody asked for
                    self._stop_early()
                    helper.join(0.02)

    def _stop_early(self) -> None:
        reader = self._small.get(CHINESE)
        if isinstance(reader, Stoppable):
            reader.stop()

    def _forget(self) -> None:
        self._model = None
        self._small = {}

    def let_go_if_idle(self) -> bool:
        """Frees the models' memory when unused for idle_seconds; True when it did."""
        with self._lock:
            if self._model is None or self._clock() - self._used < self.idle_seconds:
                return False
            self._forget()
        log.info("fast English reader let go (idle)")
        return True


def alone(folder: Path, **kw: Any) -> Parakeet:
    """The reader as the program that only reads calls has it (call_reader.py):
    loaded once and kept, then read with by several processes forked from it.
    So one thread (one with threads of its own cannot be forked, and a piece
    each is more than threads bring), and no memory pools: each of them would
    keep one, where so they share all that is loaded. With the pools off the
    8-bit weights are made ready once, as they are loaded, not for every
    piece. The same words come out, to the last digit."""
    way: dict[str, Any] = {
        "threads": 1,
        "idle_seconds": math.inf,
        "load": functools.partial(load_english, alone=True),
        "load_malaysian": functools.partial(load_malaysian, alone=True),
        "load_chinese": functools.partial(load_chinese, alone=True),
        "checked": check_alone,
    }
    return Parakeet(folder, **{**way, **kw})


def _loud(edge: np.ndarray) -> bool:
    return len(edge) > 0 and float(np.sqrt(np.mean(np.square(edge)))) >= QUIET
