"""When a version counts as slower than the one before it, and as one that
reads itself (versions.py): ordinary tests, without the models."""

from __future__ import annotations

import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from .versions import SLOWER, Read, Took, Version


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
