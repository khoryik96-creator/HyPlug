"""The reader of Chinese (dictation/chinese_reader.py), with a stand-in for
its model: what it is given, and how its parts become words with their times.
The real one is checked where it is installed: `python -m
hiringplug_ai.dictation.parakeet_check`."""

from __future__ import annotations

import base64
import threading
import time
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from hiringplug_ai.dictation import chinese_reader
from hiringplug_ai.dictation.audio import SAMPLE_RATE
from hiringplug_ai.dictation.chinese_reader import STEP_SECONDS, Chinese, parts_in, side_by_side, written
from hiringplug_ai.dictation.once import Stopped

FIRM = "公司".encode()
PARTS = [FIRM[:2], FIRM[2:3], FIRM[3:], b" bo", b"ss", b"<|yue|>", b""]  # the last: nothing said
NOTHING = len(PARTS) - 1


class Session:
    """The model: the likeliest part at each step, and what it was given."""

    def __init__(self, *best: int) -> None:
        self.best = best
        self.given: list[tuple[int, ...]] = []

    def run(self, _outputs: None, given: dict[str, np.ndarray], _options: Any) -> Any:
        self.given.append(given["x"].shape)
        heard = np.zeros((given["x"].shape[1], len(PARTS)), np.float32)
        heard[:, NOTHING] = 9
        for step, part in enumerate(self.best):
            heard[step, NOTHING] = 0
            heard[step, part] = 9
        return [heard[None]]


def test_the_parts_it_hears_become_characters_and_words_with_their_times() -> None:
    n = NOTHING
    session = Session(5, 0, 0, 1, 2, n, n, 3, 4, n, 4)
    read = Chinese(session, PARTS)(np.zeros(SAMPLE_RATE, np.float32))
    assert read.tokens == ["公", "司", " bo", "ss", "ss"], "the same part twice only with nothing between"
    steps = [1, 4, 7, 8, 10]
    assert read.timestamps == pytest.approx([round(s * STEP_SECONDS, 2) for s in steps])
    assert read.text == "公司 bossss"
    assert all(-0.01 < p <= 0 for p in read.logprobs), "how likely, of all it might have been"
    ((one, seen, wide),) = session.given
    assert (one, wide) == (1, 560)
    assert seen == pytest.approx(1 / STEP_SECONDS, abs=1)


def test_nothing_said_or_too_short_for_a_word_is_no_words() -> None:
    session = Session()
    chinese = Chinese(session, PARTS)
    assert chinese(np.zeros(SAMPLE_RATE, np.float32)).tokens == []
    assert chinese(np.zeros(chinese_reader.SHORTEST - 1, np.float32)).text == ""
    assert len(session.given) == 1


def test_a_reading_nobody_waits_for_ends_at_once_and_the_next_is_read() -> None:
    begun = threading.Event()

    class Busy(Session):
        """As the model's library: told to stop as it works, it fails."""

        def run(self, outputs: None, given: dict[str, np.ndarray], options: Any) -> Any:
            begun.set()
            until = time.monotonic() + 5
            while not options.terminate and not self.given:
                assert time.monotonic() < until, "nobody told it"
                time.sleep(0.001)
            if options.terminate:
                self.given.append(())
                raise RuntimeError("Exiting due to terminate flag being set to true.")
            return super().run(outputs, given, options)

    chinese = Chinese(Busy(0, 1, 2), PARTS)
    chinese.stop()  # nothing under way: nothing to stop
    stopped = threading.Event()

    def read() -> None:
        with pytest.raises(Stopped):
            chinese(np.zeros(SAMPLE_RATE, np.float32))
        stopped.set()

    reading = threading.Thread(target=read)
    reading.start()
    assert begun.wait(5)
    chinese.stop()
    reading.join()
    assert stopped.is_set()
    assert chinese(np.zeros(SAMPLE_RATE, np.float32)).text == "公司", "the next is read"

    class Broken(Session):
        def run(self, _outputs: None, _given: dict[str, np.ndarray], _options: Any) -> Any:
            raise RuntimeError("onnxruntime")

    with pytest.raises(RuntimeError, match="onnxruntime"):
        Chinese(Broken(), PARTS)(np.zeros(SAMPLE_RATE, np.float32))


def test_a_character_is_as_likely_as_its_bytes_and_bytes_that_make_none_are_thrown_away() -> None:
    read = written([FIRM[:1], FIRM[1:3], FIRM[3:]], [0.06, 0.12, 0.3], [-0.1, -0.3, -0.5])
    assert (read.tokens, read.timestamps) == (["公", "司"], [0.06, 0.3])
    assert read.logprobs == pytest.approx([-0.2, -0.5])
    broken = [bytes([0xE5])] * chinese_reader.LOST
    read = written([*broken, b" ok"], [0.06 * n for n in range(9)], [-1.0] * 9)
    assert read.tokens == [" ok"]
    # Several characters in one part are words of their own, as mixed_words.py takes them.
    assert written(["公司ok".encode()], [0.6], [-0.1]).tokens == ["公", "司", "ok"]


def test_the_sound_is_given_seven_side_by_side_every_sixth() -> None:
    bands = np.arange(20, dtype=np.float32)[:, None] * np.ones((1, 80), np.float32)
    seen = side_by_side(bands).reshape(-1, 7, 80)[:, :, 0]
    assert seen.tolist() == [
        [0, 0, 0, 0, 1, 2, 3],
        [3, 4, 5, 6, 7, 8, 9],
        [9, 10, 11, 12, 13, 14, 15],
        [15, 16, 17, 18, 19, 19, 19],
    ]


def test_its_parts_are_read_from_its_file(tmp_path: Path) -> None:
    file = tmp_path / "tokens.txt"
    lines = [f"{base64.b64encode(part).decode()} {n}" for n, part in enumerate(PARTS)]
    file.write_text("\n".join(lines) + "\n", encoding="ascii")
    assert parts_in(file) == PARTS
