"""Reads recordings with whisper.cpp: the same Whisper model, in GGML's format
(turbo with 5-bit weights), worked out by GGML's own processor code and
OpenBLAS instead of Intel MKL and oneDNN. MKL runs its slow code on other
makers' processors (on the owner's AMD server the model read at a quarter of
the speed of speech, and its 8-bit and oneDNN maths wrote "!!!!"); GGML and
OpenBLAS run at full speed on any x86-64 processor.

Built by deploy/whisper-cpp.sh into a folder (HP_AI_DICTATION_CPP): its
whisper-cli is run once per recording, in a process of its own, so a reading
that goes wrong (or a lease lost meanwhile) is stopped without touching the
worker. It runs in one of two folders of processor code: "all" (the best this
processor has) or "avx2" (none wider): the speech check (check.py) reads a
known clip with each and keeps what reads it right. Silences are skipped by
Silero's speech finder (nothing is made up in them), and what is not speech
(music, noises) is not written. What was said is never logged.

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
import tempfile
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .audio import SAMPLE_RATE, write_wav
from .fetch import GGML, VAD

log = logging.getLogger(__name__)

COMPUTE = "whisper.cpp"  # the engine.compute of a model read by whisper.cpp
CODE = "WHISPER_CPP_CODE"  # in a speech check setting: the folder of processor code it runs in
CODES = ("all", "avx2")
CLI = Path("bin") / "whisper-cli"
POLL_SECONDS = 2.0  # how often a reading's lease is kept while whisper-cli works
# A reading stopped after this long (a stuck one): far slower than speech.
MIN_TIMEOUT_SECONDS = 120.0
TIMEOUT_PER_SECOND = 10.0


class CppError(Exception):
    """whisper-cli did not read the recording (it stopped, or took too long)."""


@dataclass(frozen=True)
class Cpp:
    """whisper.cpp built into home, with the model and speech finder it reads with."""

    home: Path
    model: Path
    vad: Path

    @classmethod
    def found(cls, home: Path | None, folder: Path, name: str) -> Cpp | None:
        """whisper.cpp when it is built in home and the model's GGML files are in folder."""
        if home is None:
            return None
        # Full paths: whisper-cli runs in its processor code's folder.
        home, folder = home.resolve(), folder.resolve()
        cpp = cls(home, folder / GGML[name][0], folder / VAD[0])
        return cpp if cpp.installed() else None

    def installed(self) -> bool:
        return (
            (self.home / CLI).is_file()
            and all((self.home / code).is_dir() for code in CODES)
            and self.model.is_file()
            and self.vad.is_file()
        )

    def command(self, wav: Path, language: str, hints: str, threads: int) -> list[str]:
        # As faster-whisper reads (engine.py): one candidate at a time
        # (greedy), no earlier text carried into the next stretch (one
        # misheard part does not repeat), the hints as its prompt.
        cmd = [
            str(self.home / CLI),
            "--model", str(self.model),
            "--file", str(wav),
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
        ]  # fmt: skip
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
        with tempfile.TemporaryDirectory(prefix="hp-dictation-") as folder:
            wav = Path(folder) / "piece.wav"
            write_wav(wav, audio)
            env = {**os.environ, "OPENBLAS_NUM_THREADS": str(threads), "OMP_NUM_THREADS": str(threads)}
            cmd = self.command(wav, language, hints, threads)
            out, err, exit_code = _run(cmd, self.home / code, env, alive, limit)
        if exit_code != 0:
            # Its own messages (what it loaded, why it stopped), never the words heard.
            last = err.strip().splitlines()[-1] if err.strip() else ""
            log.warning("whisper.cpp stopped", extra={"exit_code": exit_code, "said": last[:300]})
            raise CppError(f"whisper.cpp stopped (exit code {exit_code})")
        return " ".join(line.strip() for line in out.splitlines() if line.strip())


def _run(
    cmd: list[str], cwd: Path, env: dict[str, str], alive: Callable[[], None], limit: float
) -> tuple[str, str, int]:
    """Runs cmd in cwd, keeping the lease every few seconds; stopped when too slow or alive raises."""
    started = time.monotonic()
    proc = subprocess.Popen(  # noqa: S603 # whisper-cli, its arguments a list: no shell
        cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace"
    )
    try:
        while True:
            try:
                out, err = proc.communicate(timeout=POLL_SECONDS)
            except subprocess.TimeoutExpired:
                if time.monotonic() - started > limit:
                    raise CppError(f"whisper.cpp took over {math.ceil(limit)} seconds") from None
                alive()
            else:
                return out, err, proc.returncode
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
    found = Cpp.found(home, folder.default_folder(), name)
    if found is None:
        print(f"whisper.cpp is not built with the {name} model's files (in {home}): run task setup")
        return 2
    from .audio import decode  # noqa: PLC0415

    clip = decode(check.CLIP)
    print(f"whisper.cpp in {found.home}, model {found.model.name}, {os.cpu_count()} CPUs")
    wrong = 0
    for code in CODES:
        started = time.monotonic()
        try:
            right = check.read_right(found.read(clip, "en", "", threads=os.cpu_count() or 2, code=code))
            how = "read it right" if right else "read it WRONG"
        except CppError as e:
            right, how = False, f"did not read it ({e})"
        took = time.monotonic() - started
        wrong += not right
        print(f"{code}: {how} in {took:.1f} s ({took / check.CLIP_SECONDS:.2f} s per second of speech)")
    return 1 if wrong else 0


if __name__ == "__main__":
    raise SystemExit(main())
