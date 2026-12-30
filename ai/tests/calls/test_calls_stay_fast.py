"""Recorded calls stay fast (AGENTS.md, rule 15): what every change is held to.

    task test:calls    (the readers' models: task setup; PostgreSQL: task db:up)

The program that reads recorded calls runs as on a server, with its real
models. A piece of 20 seconds (from a speech in the public domain, in English)
is sent to it as calls set to English, Malay and Chinese send theirs. Its words
must come from the fast readers, and be right. They must not come later than
from the version before this one, which reads the same pieces turn about with
it, with its own code, libraries, models and database. And what they cost is
held to a limit, so that many small steps do not add up."""

from __future__ import annotations

import os
from contextlib import ExitStack
from dataclasses import dataclass, replace
from pathlib import Path

import pytest

from hiringplug_ai.dictation.check import read_right
from hiringplug_ai.dictation.folder import parakeet_folder

from ..test_queue_db import made_from
from .versions import SLOWER, Took, Version, english_sums, served_piece

pytestmark = pytest.mark.calls

REPO = Path(__file__).resolve().parents[3]
# A checkout of the version before this one, its models in it (made by
# .github/scripts/calls-stay-fast.sh), or NOTHING_CHANGED in what reads calls.
BEFORE, NOTHING_CHANGED = "HP_TEST_CALLS_BEFORE", "nothing changed"

# What is sent at the same moment, and what it may cost at most, counted in
# the English model's own sums for the piece (english_sums): a tenth more than
# on the kind of GitHub's machines where it costs the most. Made faster, lower
# it; never raise it.
KINDS = {
    "an English call": (("en",), 1.5),
    "a call set to Malay": (("ms",), 1.5),
    "a call set to Chinese": (("zh",), 2.1),
    "nine calls at once": (("en",) * 9, 9.2),
}
# Each version is started this often (one start of a program is quicker than
# the next by chance) and reads each kind so often after each; its quickest
# readings count, of all and of each start (Took.times). Where this one looks
# slower, or over its limit, both are started more often before it is called
# so: other work on the machine makes readings slower, never quicker.
STARTS, STARTS_AT_MOST, READINGS = 3, 10, 3


@dataclass
class Measured:
    kinds: dict[str, Took]
    sums: float  # the English model's own, in seconds


@pytest.fixture(scope="module")
def measured(tmp_path_factory: pytest.TempPathFactory, request: pytest.FixtureRequest) -> Measured:
    asked = os.environ.get(BEFORE, "")
    if not asked:
        pytest.fail(f"run it with `task test:calls`, which brings the version before this one ({BEFORE})")
    checkouts = {"now": (REPO, parakeet_folder())}
    if asked != NOTHING_CHANGED:
        checkouts["before"] = (Path(asked), Path(asked) / "ai" / ".models" / "parakeet-v2")
    kinds = {kind: Took() for kind in KINDS}
    sums, quickest = english_sums(parakeet_folder()), float("inf")
    with ExitStack() as stack:
        piece = stack.enter_context(served_piece(tmp_path_factory.mktemp("storage")))
        databases = {
            name: stack.enter_context(made_from(checkout / "backend" / "db" / "migrations"))
            for name, (checkout, _) in checkouts.items()
        }
        for start in range(STARTS_AT_MOST):
            if start >= STARTS and not any(
                t.looks_slow(quickest, KINDS[kind][1]) for kind, t in kinds.items()
            ):
                break
            with ExitStack() as running:
                versions: list[tuple[str, Version]] = []
                for name, (checkout, models) in checkouts.items():
                    logs = tmp_path_factory.mktemp(name)
                    versions.append((name, Version(checkout, models, databases[name], piece, logs)))
                    running.callback(versions[-1][1].end)
                for name, version in list(versions):
                    if version.reads_itself():
                        version.reads("en", "en", "en")  # each reader's first is slower
                    elif name == "now":
                        pytest.fail(f"its fast readers do not read on this machine:\n{version.said()}")
                    else:
                        versions.remove((name, version))  # nothing to compare with here
                for _ in range(READINGS):
                    versions.reverse()  # neither is always the one that reads first
                    quickest = min(quickest, sums())
                    for kind, (languages, _limit) in KINDS.items():
                        for name, version in versions:
                            getattr(kinds[kind], name).append(replace(version.reads(*languages), start=start))
    found = Measured(kinds, quickest)
    _say(found, request)
    return found


def _say(found: Measured, request: pytest.FixtureRequest) -> None:
    """Into the log, and at the top of the run's page on GitHub: how fast, passed or not."""
    rows = [f"The English model's own sums: {found.sums:.2f} s"]
    for kind, took in found.kinds.items():
        before = took.seconds_before
        beside = "none before" if before is None else f"before {before:.2f} s: {took.times:.2f} times as long"
        cost = f"{took.cost(found.sums):.2f} times those sums (at most {KINDS[kind][1]})"
        rows.append(f"{kind}: words after {took.seconds:.2f} s ({beside}), {cost}")
    capturing = request.config.pluginmanager.getplugin("capturemanager")
    assert capturing is not None
    with capturing.global_and_fixture_disabled():
        print("", *rows, sep="\n")
    if page := os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(page).open("a", encoding="utf-8") as f:
            f.write("".join(f"- {row}\n" for row in rows))


@pytest.mark.parametrize("kind", KINDS)
def test_the_fast_readers_read_it_right(measured: Measured, kind: str) -> None:
    for read in measured.kinds[kind].now:
        assert read.left_to_whisper == 0, "Whisper reads it, minutes later when many call at once"
        assert len(read.words) == len(KINDS[kind][0])
        assert all(read_right(words) for words in read.words), read.words


@pytest.mark.parametrize("kind", KINDS)
def test_its_words_come_no_later_than_from_the_version_before(measured: Measured, kind: str) -> None:
    took = measured.kinds[kind]
    assert not took.slower, (
        f"{kind}: {took.seconds:.2f} s, and {took.seconds_before:.2f} s with the version before this one:"
        f" {took.times:.2f} times as long, in the middle one of the starts too (more than {SLOWER} is slower)"
    )


@pytest.mark.parametrize("kind", KINDS)
def test_it_costs_no_more_than_its_limit(measured: Measured, kind: str) -> None:
    cost, limit = measured.kinds[kind].cost(measured.sums), KINDS[kind][1]
    assert cost <= limit, f"{kind}: {cost:.2f} times the English model's own sums, at most {limit}"
