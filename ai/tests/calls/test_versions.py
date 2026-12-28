"""When a version counts as slower than the one before it (versions.py): an
ordinary test, without the models."""

from __future__ import annotations

from .versions import SLOWER, Read, Took


def _read(seconds: float, left_to_whisper: int = 0) -> Read:
    return Read(seconds, ["Notice period one month."], left_to_whisper)


def test_the_quickest_reading_of_each_version_counts() -> None:
    took = Took(now=[_read(3.0), _read(1.0)], before=[_read(1.0), _read(1.4)])
    assert (took.seconds, took.seconds_before) == (1.0, 1.0)
    assert not took.slower, "busy for a moment is not slower"


def test_a_little_slower_is_chance_and_more_is_not() -> None:
    assert not Took(now=[_read(SLOWER - 0.01)], before=[_read(1.0)]).slower
    assert Took(now=[_read(SLOWER + 0.01)], before=[_read(1.0), _read(2.0)]).slower


def test_with_nothing_to_compare_with_only_the_limits_hold() -> None:
    assert not Took(now=[_read(9.0)]).slower, "nothing that reads calls has changed"
    left = Took(now=[_read(1.0)], before=[_read(0.1, left_to_whisper=1)])
    assert left.seconds_before is None, "handed on at once is not read at once"
    assert not left.slower
