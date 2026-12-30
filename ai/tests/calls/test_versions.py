"""When a version counts as slower than the one before it, and as one that
reads itself (versions.py): ordinary tests, without the models."""

from __future__ import annotations

import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from .versions import SLOWER, Read, Took, Version


def _read(seconds: float, left_to_whisper: int = 0) -> Read:
    return Read(seconds, ["Notice period one month."], left_to_whisper)


def _starts(*seconds: float) -> list[Read]:
    """One reading after each start."""
    return [Read(s, ["Notice period one month."], 0, start) for start, s in enumerate(seconds)]


def test_the_quickest_reading_of_each_version_counts() -> None:
    took = Took(now=[_read(3.0), _read(1.0)], before=[_read(1.0), _read(1.4)])
    assert (took.seconds, took.seconds_before) == (1.0, 1.0)
    assert not took.slower, "busy for a moment is not slower"


def test_a_little_slower_is_chance_and_more_is_not() -> None:
    assert not Took(now=[_read(SLOWER - 0.01)], before=[_read(1.0)]).slower
    assert Took(now=[_read(SLOWER + 0.01)], before=[_read(1.0), _read(2.0)]).slower


def test_one_lucky_reading_before_does_not_make_this_one_slower() -> None:
    """Three versions as fast as the one before them failed so (1.301.0, 1.301.1)."""
    lucky = Took(now=_starts(1.0, 1.02, 0.99, 1.01), before=_starts(1.0, 1.01, 0.88, 1.0))
    assert lucky.seconds > 1.1 * (lucky.seconds_before or 0), "by the quickest reading alone it would be"
    assert not lucky.slower


def test_a_machine_busy_for_a_while_does_not_make_it_slower() -> None:
    assert not Took(now=_starts(1.0, 1.4, 1.3), before=_starts(1.0, 1.0, 1.0)).slower


def test_a_slower_version_is_slower_in_every_way() -> None:
    before = (1.0, 1.2, 0.95, 1.05)
    slower = Took(now=_starts(*(1.08 * s for s in before)), before=_starts(*before))
    assert slower.slower
    assert slower.times == pytest.approx(1.08)


def test_each_start_counts_by_its_quickest_reading() -> None:
    busy_first = [Read(1.3, [], 0, start) for start in range(2)]
    assert Took(now=[*busy_first, *_starts(1.0, 1.0, 1.0)], before=_starts(1.0, 1.0, 0.9)).times == 1.0


def test_a_start_whose_calls_went_to_whisper_is_not_compared() -> None:
    before = [_read(0.1, left_to_whisper=1), *_starts(0.0, 1.0, 1.0, 0.9)[1:]]
    assert Took(now=_starts(1.0, 1.0, 1.0, 1.0), before=before).times == 1.0


def test_a_version_that_leaves_calls_to_whisper_fails_for_that_alone() -> None:
    assert not Took(now=[_read(0.1, left_to_whisper=1)], before=[_read(1.0)]).slower


def test_with_nothing_to_compare_with_only_the_limits_hold() -> None:
    assert not Took(now=[_read(9.0)]).slower, "nothing that reads calls has changed"
    left = Took(now=[_read(1.0)], before=[_read(0.1, left_to_whisper=1)])
    assert left.seconds_before is None, "handed on at once is not read at once"
    assert not left.slower


def test_a_version_is_tried_again_where_it_looks_slower_or_over_its_limit() -> None:
    """Else other work on the machine fails a fine one."""
    took = Took(now=[_read(1.5)], before=[_read(1.45)])
    assert took.cost(1.0) == 1.5
    assert not took.looks_slow(1.0, 1.5)
    assert took.looks_slow(1.0, 1.4)
    assert Took(now=[_read(1.5)], before=[_read(1.0)]).looks_slow(1.0, 9.0)


def test_who_reads_is_known_only_once_it_is_written(tmp_path: Path) -> None:
    """Looked at in between, a version that read well failed: "its fast readers do not read"."""
    version: Any = object.__new__(Version)  # without its program and its database
    version._run, version._ready = SimpleNamespace(poll=lambda: None), tmp_path / "ready"
    for says in ("parakeet", "whisper"):
        version._ready.write_text("", encoding="utf-8")
        writes = threading.Timer(0.05, version._ready.write_text, (says,), {"encoding": "utf-8"})
        writes.start()
        assert version.reads_itself() == (says == "parakeet")
        writes.join()
