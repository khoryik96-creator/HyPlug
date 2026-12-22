"""Reads recordings with whisper.cpp: the same Whisper model, in GGML's format
(turbo with 8-bit weights), worked out by GGML's own processor code and
OpenBLAS instead of Intel MKL and oneDNN. MKL runs its slow code on other
makers' processors (on the owner's AMD server the model read at a quarter of
the speed of speech, and its 8-bit and oneDNN maths wrote "!!!!"); GGML and
OpenBLAS run at full speed on any x86-64 processor.

Built by deploy/whisper-cpp.sh into a folder (HP_AI_DICTATION_CPP): its
whisper-cli is run once per recording, in a process of its own, so a reading
that goes wrong (or a lease lost meanwhile) is stopped without touching the
worker. The recording reaches it on its standard input (never written to
disk), and it gets no setting of the worker's (keys, the database's
password). It runs in one of two folders of processor code: "all" (the best this
processor has) or "avx2" (none wider): the speech check (check.py) reads a
known clip with each and keeps what reads it right. Silences are skipped by
Silero's speech finder (nothing is made up in them), with faster-whisper's
margins (a pause splits speech only after 2 seconds, and 0.4 seconds are kept
either side, so no word's edge is cut), and what is not speech (music,
noises) is not written. What was said is never logged.

    python -m hiringplug_ai.dictation.cpp
        reads the known clip with each processor code, says how it went and
        how fast (in the AI worker's container: docker compose exec ai-worker
        /app/.venv/bin/python -m hiringplug_ai.dictation.cpp)
"""

from __future__ import annotations

import logging
import math
import os
import subprocess
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .audio import SAMPLE_RATE, wav
from .fetch import GGML, VAD

log = logging.getLogger(__name__)

COMPUTE = "whisper.cpp"  # the engine.compute of a model read by whisper.cpp
CODE = "WHISPER_CPP_CODE"  # in a speech check setting: the folder of processor code it runs in
CODES = ("all", "avx2")
CLI = Path("bin") / "whisper-cli"
POLL_SECONDS = 2.0  # how often a reading is looked at while whisper-cli works (stuck, lease lost)
ALIVE_SECONDS = 15.0  # how often its lease is renewed meanwhile (a write to the database)
# A reading stopped after this long (a stuck one): far slower than speech.
MIN_TIMEOUT_SECONDS = 120.0
TIMEOUT_PER_SECOND = 10.0
# Whisper hears 30 seconds at a time (1500 steps of its audio context). A piece
# is read at its own length, from 10 s, with 2 s to spare (the speech finder's
# margins), instead of padded to 30 s: about 1.7 times as fast for a 10 s
# piece. The context is rounded up to whisper.cpp's blocks of 256: its
# attention reads whole blocks, and steps beyond the context in the last one
# are empty (unmasked), which would thin out what the model hears; within the
# context the rest is silence, as in a 30 s window.
WINDOW_SECONDS = 30.0
CONTEXT_PER_SECOND = 50
FULL_CONTEXT = 1500
CONTEXT_BLOCK = 256
SHORTEST_SECONDS = 10.0
SPARE_SECONDS = 2.0


def audio_context(seconds: float) -> int | None:
    """whisper-cli's --audio-ctx for a recording this long; None: the whole window."""
    steps = math.ceil((max(seconds, SHORTEST_SECONDS) + SPARE_SECONDS) * CONTEXT_PER_SECOND)
    blocks = math.ceil(steps / CONTEXT_BLOCK) * CONTEXT_BLOCK
    return None if blocks >= FULL_CONTEXT else blocks


def cpus() -> int:
    """The CPUs this process may use (its container's, not the whole host's)."""
    count: Callable[[], int | None] = getattr(os, "process_cpu_count", os.cpu_count)  # Python 3.13: affinity
    return count() or 2


# Fewer threads than this a reading is slow for whoever waits on it. More gain
# less and less: two readings of three threads each get through more speech
# than one of seven.
LEAST_THREADS = 3


def readings_at_once(cpus: int, readers: int) -> int:
    """How many whisper.cpp readings run side by side: up to readers, each with LEAST_THREADS or more."""
    return min(max(1, readers), max(1, (cpus - 1) // LEAST_THREADS))


def reading_threads(cpus: int, readers: int = 1) -> int:
    """Each reading's threads, one CPU left to the rest of the server (from 3).
    Its threads wait for each other at every step, so one held up by another
    program holds up the whole reading: with one CPU busy elsewhere, all of
    them read 1.8 times slower than all but one."""
    return (cpus - 1) // readings_at_once(cpus, readers) if cpus >= 3 else cpus


class CppError(Exception):
    """whisper-cli did not read the recording (it stopped, or took too long)."""


@dataclass(frozen=True)
class Cpp:
    """whisper.cpp built into home, with the model and speech finder it reads with."""

    home: Path
    model: Path
    vad: Path
    readers: int = 1  # readings at once, at most (HP_AI_DICTATION_READERS)

    def at_once(self, cpus: int) -> int:
        return readings_at_once(cpus, self.readers)

    def threads(self, cpus: int) -> int:
        return reading_threads(cpus, self.readers)

    @classmethod
    def found(cls, home: Path | None, folder: Path, name: str, readers: int = 1) -> Cpp | None:
        """whisper.cpp when it is built in home and the model's GGML files are in folder."""
        if home is None:
            return None
        # Full paths: whisper-cli runs in its processor code's folder.
        home, folder = home.resolve(), folder.resolve()
        cpp = cls(home, folder / GGML[name][0], folder / VAD[0], readers)
        return cpp if cpp.installed() else None

    def installed(self) -> bool:
        return (
            (self.home / CLI).is_file()
            and all((self.home / code).is_dir() for code in CODES)
            and self.model.is_file()
            and self.vad.is_file()
        )

    def command(self, language: str, hints: str, threads: int, seconds: float = WINDOW_SECONDS) -> list[str]:
        # As faster-whisper reads (engine.py): one candidate at a time
        # (greedy), no earlier text carried into the next stretch (one
        # misheard part does not repeat), the hints as its prompt, its speech
        # finder's margins. The recording comes on standard input ("-"); its
        # words go to standard output as text (only when asked for, then).
        cmd = [
            str(self.home / CLI),
            "--model", str(self.model),
            "--file", "-",
            "--output-txt",
            "--language", language,
            "--threads", str(threads),
            "--beam-size", "1",
            "--best-of", "1",
            "--max-context", "0",
            "--no-timestamps",
            "--no-prints",
            "--suppress-nst",
            "--vad",
            "--vad-model", str(self.vad),
            "--vad-min-silence-duration-ms", "2000",
            "--vad-speech-pad-ms", "400",
        ]  # fmt: skip
        context = audio_context(seconds)
        if context is not None:
            cmd += ["--audio-ctx", str(context)]
        if hints:
            cmd += ["--prompt", hints]
        return cmd

    def read(
        self,
        audio: np.ndarray,
        language: str,
        hints: str,
        alive: Callable[[], None] = lambda: None,
        *,
        threads: int,
        code: str,
        timeout: float | None = None,
    ) -> str:
        """The words heard. alive is called every few seconds while it works
        (an exception from it, a lease lost, stops the reading)."""
        if code not in CODES:
            raise ValueError(f"no whisper.cpp processor code {code!r}")
        seconds = len(audio) / SAMPLE_RATE
        limit = timeout if timeout is not None else max(MIN_TIMEOUT_SECONDS, TIMEOUT_PER_SECOND * seconds)
        cmd = self.command(language, hints, threads, seconds)
        out, err, exit_code = _run(cmd, self.home / code, _env(threads), wav(audio), alive=alive, limit=limit)
        if exit_code != 0:
            # Its own messages (what it loaded, why it stopped), never the words heard.
            last = err.strip().splitlines()[-1] if err.strip() else ""
            log.warning("whisper.cpp stopped", extra={"exit_code": exit_code, "said": last[:300]})
            raise CppError(f"whisper.cpp stopped (exit code {exit_code})")
        return " ".join(line.strip() for line in out.splitlines() if line.strip())


def _env(threads: int) -> dict[str, str]:
    """What whisper-cli is given: where programs are, the language of its
    messages and its threads; none of the worker's settings (keys, passwords).
    OpenBLAS's threads sleep as soon as their sum is done (by default they
    spin a while, taking the CPUs whisper.cpp's own threads need next)."""
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "LANG", "LC_ALL", "TMPDIR")}
    return {
        **env,
        "OPENBLAS_NUM_THREADS": str(threads),
        "OMP_NUM_THREADS": str(threads),
        "OPENBLAS_THREAD_TIMEOUT": "4",
    }


def _run(
    cmd: list[str], cwd: Path, env: dict[str, str], data: bytes, *, alive: Callable[[], None], limit: float
) -> tuple[str, str, int]:
    """Runs cmd in cwd with data on its standard input; its lease is kept now
    and then. Stopped when too slow, or when alive raises."""
    started = kept = time.monotonic()
    proc = subprocess.Popen(  # noqa: S603 # whisper-cli, its arguments a list: no shell
        cmd, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE
    )
    pending: bytes | None = data  # sent once: communicate goes on sending it after a timeout
    try:
        while True:
            try:
                out, err = proc.communicate(pending, timeout=POLL_SECONDS)
            except subprocess.TimeoutExpired:
                pending = None
                now = time.monotonic()
                if now - started > limit:
                    raise CppError(f"whisper.cpp took over {math.ceil(limit)} seconds") from None
                if now - kept >= ALIVE_SECONDS:
                    kept = now
                    alive()
            else:
                # Its words in UTF-8, whatever this machine's language setting.
                return out.decode("utf-8", "replace"), err.decode("utf-8", "replace"), proc.returncode
    except BaseException:
        proc.kill()
        proc.communicate()
        raise


def main() -> int:
    """Reads the known clip with each processor code: 0 when each reads it
    right, 1 when one does not, 2 when whisper.cpp is not there."""
    from . import check, folder  # noqa: PLC0415 # check imports this module

    name = folder.model_name()
    home = folder.cpp_home()
    readers = int(os.environ.get("HP_AI_DICTATION_READERS", "").strip() or folder.READERS)
    found = Cpp.found(home, folder.default_folder(), name, readers)
    if found is None:
        print(f"whisper.cpp is not built with the {name} model's files (in {home}): run task setup")
        return 2
    from .audio import decode  # noqa: PLC0415

    clip = decode(check.CLIP)
    threads = found.threads(cpus())
    print(
        f"whisper.cpp in {found.home}, model {found.model.name}, {threads} of {cpus()} CPUs "
        f"a recording, {found.at_once(cpus())} at once"
    )
    wrong = 0
    for code in CODES:
        started = time.monotonic()
        try:
            right = check.read_right(found.read(clip, "en", "", threads=threads, code=code))
            how = "read it right" if right else "read it WRONG"
        except CppError as e:
            right, how = False, f"did not read it ({e})"
        took = time.monotonic() - started
        wrong += not right
        print(f"{code}: {how} in {took:.1f} s ({took / check.CLIP_SECONDS:.2f} s per second of speech)")
    return 1 if wrong else 0


if __name__ == "__main__":
    raise SystemExit(main())
