"""The processes of the program that reads recorded calls (speech_worker.py):
one parent, and its children, forked from it once the models are loaded, so
all of them read with one copy.

The parent only waits: for a child that ended (another is forked at once), for
one that hangs (it is killed), and for the word to stop (each child finishes
the recording it reads). It has no thread, database connection or recording
of its own, ever: a child would come to life with a share in it, and wait for
ever for what a thread of its parent held at that moment. With a thread it
ends instead of forking. What it knows of its children it reads from the board
(memory they share) and from /proc: Linux only, as its container is.

A hang is told by the work done, not by the clock alone, so neither a
recording of ten minutes nor a server short of processors is taken for one:
hardly any processor time in STILL_SECONDS (it waits for what never comes), or
many times what a recording of its length takes (it goes round for ever)."""

from __future__ import annotations

import ctypes
import gc
import logging
import mmap
import os
import signal
import threading
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import NoReturn

log = logging.getLogger(__name__)

STILL_SECONDS = 10.0
# Processor seconds: less than this is no reading, but what renewing its lease takes.
HARDLY_WORK = 0.05
LOOK_SECONDS = 1.0  # how often each is looked at
# The processor seconds a second of speech may take (five times and more what it
# does with all three readers), and these besides, for opening the recording.
WORK_A_SECOND, WORK_MORE = 1.0, 5.0
# Seconds until the next child, by how many before it ended young, one after
# another, with nothing in hand: something is wrong with all of them then. One
# that a recording ended is followed at once (that recording's tries are counted).
AGAIN_AFTER = (0.0, 0.0, 1.0, 5.0, 15.0)
YOUNG_SECONDS = 10.0
MOST_READINGS = 8
# Blocked in the parent, which waits for them; each child lets them through again.
_WAITED_FOR = {signal.SIGCHLD, signal.SIGTERM, signal.SIGINT}
_PR_SET_PDEATHSIG = 1  # prctl: the signal sent to a process when its parent ends


def readings(cpus: int) -> int:
    """How many recordings are read at the same time: three for every four
    processors (each takes one), the rest left to the server's other work."""
    return min(MOST_READINGS, max(1, cpus * 3 // 4))


class Line(ctypes.Structure):
    """A child's line on the board. Only the child writes there, until it is dead."""

    ready: float  # 1 once it has begun to ask for work
    since: float  # when it had the recording it reads (time.monotonic()); 0: none
    speech: float  # how long that one is, in seconds, once opened
    _fields_ = (("ready", ctypes.c_double), ("since", ctypes.c_double), ("speech", ctypes.c_double))

    def reads(self, seconds: float = 0.0) -> None:
        """It has a recording in hand (seconds long, once it is opened)."""
        self.speech, self.since = seconds, self.since or time.monotonic()

    def rests(self) -> None:
        self.since = 0.0

    def clear(self) -> None:
        self.ready = self.since = self.speech = 0.0


def board(lines: int) -> ctypes.Array[Line]:
    """So many lines in memory shared with every child forked from here on."""
    return (Line * lines).from_buffer(mmap.mmap(-1, ctypes.sizeof(Line) * lines))


def spare(lines: Iterable[Line], readings: int) -> int:
    """How many threads beside its own one may read with (parakeet.py: up to
    two, the first busy half of the time), asked by it with a recording in
    hand: so many that all of them together leave the rest of the server alone."""
    reading = sum(1 for line in lines if line.since)
    return 2 if 3 * reading <= readings else 1 if 3 * reading <= 2 * readings else 0


def threads(pid: int | str = "self") -> int:
    return len(os.listdir(f"/proc/{pid}/task"))


def work(pid: int) -> float:
    """The processor seconds a process has used, all its threads together."""
    with open(f"/proc/{pid}/stat", encoding="utf-8") as f:
        fields = f.read().rsplit(")", 1)[1].split()  # after its name, which may hold anything
    return (int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK")


@dataclass
class Child:
    """One place among the children: whoever holds it now, and how it went before."""

    name: str
    line: Line
    live: Callable[[Line, threading.Event], None]  # its whole life, until the event says stop
    pid: int = 0
    born: float = 0.0
    young: int = 0  # how many in a row ended young
    due: float = 0.0  # when the next is forked
    # The reading looked at (its `since`), the work it began with, the work
    # when last looked at, and when that last grew.
    reading: float = 0.0
    began: float = 0.0
    used: float = 0.0
    moved: float = 0.0


class Family:
    """The children, kept alive until the word to stop. ready is told once
    each has begun to ask for work (True), and at a stop (False)."""

    def __init__(self, children: list[Child], ready: Callable[[bool], None] = lambda yes: None) -> None:
        self.children = children
        self._ready = ready
        self._said = False
        self._stopping = False
        self._looked = time.monotonic()

    def run(self) -> None:
        """Until told to stop, and every child has ended."""
        signal.pthread_sigmask(signal.SIG_BLOCK, _WAITED_FOR)
        # As Python's own documentation says for a process that forks: what is
        # shared is then never moved about by the collector.
        gc.disable()
        gc.collect()
        gc.freeze()
        while not self._stopping or any(c.pid for c in self.children):
            self._fork_due()
            if not self._said and all(c.line.ready for c in self.children):
                self._said = True
                self._ready(True)
            got = signal.sigtimedwait(_WAITED_FOR, 0.5 if self._said else 0.05)
            if got is not None and got.si_signo != signal.SIGCHLD:
                self._stop()
            self._bury()
            self._watch()

    def _stop(self) -> None:
        if self._stopping:
            return
        self._stopping = True
        self._ready(False)
        for c in self.children:
            if c.pid:
                os.kill(c.pid, signal.SIGTERM)

    def _fork_due(self) -> None:
        now = time.monotonic()
        for c in self.children:
            if not c.pid and not self._stopping and now >= c.due:
                self._fork(c)

    def _fork(self, c: Child) -> None:
        if (n := threads()) != 1:
            raise RuntimeError(f"no child is forked from a process with {n} threads")
        born, parent = time.monotonic(), os.getpid()
        try:
            pid = os.fork()
        except OSError:
            log.exception("a reader could not be started: tried again")
            c.due = born + 1
            return
        if pid == 0:
            self._live(c, parent)
        c.pid, c.born, c.reading = pid, born, 0.0
        log.info("reader started", extra={"reader": c.name, "pid": pid})

    @staticmethod
    def _live(c: Child, parent: int) -> NoReturn:
        """The child's whole life."""
        code = 1
        try:
            ctypes.CDLL(None).prctl(_PR_SET_PDEATHSIG, signal.SIGKILL)  # it never outlives its parent
            stop = threading.Event()
            signal.signal(signal.SIGTERM, lambda *_: stop.set())
            signal.signal(signal.SIGINT, signal.SIG_IGN)
            gc.enable()
            signal.pthread_sigmask(signal.SIG_UNBLOCK, _WAITED_FOR)
            if os.getppid() == parent:  # else it ended before the first line above
                c.live(c.line, stop)
            code = 0
        except BaseException:
            log.exception("a reader broke")
        finally:
            logging.shutdown()
            os._exit(code)  # never what the parent does as it ends

    def _bury(self) -> None:
        """Takes note of every process that ended (also one of nobody's: this
        may be the container's first process, which gets all orphans)."""
        while True:
            try:
                pid, how = os.waitpid(-1, os.WNOHANG)
            except ChildProcessError:
                return
            if not pid:
                return
            for c in self.children:
                if c.pid == pid:
                    self._ended(c, os.waitstatus_to_exitcode(how))

    def _ended(self, c: Child, code: int) -> None:
        now = time.monotonic()
        c.young = c.young + 1 if now - c.born < YOUNG_SECONDS and not c.line.since else 0
        c.due = now + AGAIN_AFTER[min(c.young, len(AGAIN_AFTER) - 1)]
        if not self._stopping:
            log.warning(
                "a reader ended: another is started",
                extra={
                    "reader": c.name,
                    "pid": c.pid,
                    "exit_code": code,
                    "in_hand": bool(c.line.since),
                    "after_s": round(c.due - now, 1),
                },
            )
        c.pid = 0
        c.line.clear()

    def _watch(self) -> None:
        """Kills those that hang: what they had in hand is read by the next."""
        now = time.monotonic()
        if now - self._looked < LOOK_SECONDS:
            return
        stood_still = now - self._looked > STILL_SECONDS / 2  # this one too: the whole server did
        self._looked = now
        for c in self.children:
            if stood_still:
                c.moved = now
            if c.pid and (why := self._hangs(c, now)):
                log.error(
                    "a reader hangs: killed",
                    extra={"reader": c.name, "pid": c.pid, "why": why, "speech_s": round(c.line.speech, 1)},
                )
                os.kill(c.pid, signal.SIGKILL)

    @staticmethod
    def _hangs(c: Child, now: float) -> str:
        """Why it is held to hang, "" while it is not."""
        since, speech = c.line.since, c.line.speech
        if not since:
            c.reading = 0.0
            return ""
        try:
            used = work(c.pid)
        except (OSError, IndexError):  # it has just ended
            return ""
        if c.reading != since:
            c.reading, c.began, c.used, c.moved = since, used, used, now
            return ""
        if used - c.used >= HARDLY_WORK:  # since it was last seen to work
            c.used, c.moved = used, now
        if now - c.moved > STILL_SECONDS:
            return f"no work for {STILL_SECONDS:g} seconds"
        if used - c.began > WORK_A_SECOND * speech + WORK_MORE:
            return f"{used - c.began:.0f} processor seconds"
        return ""
