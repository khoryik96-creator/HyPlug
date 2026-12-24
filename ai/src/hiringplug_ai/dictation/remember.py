"""The speech check's choice (check.py), remembered across the worker's
restarts, so after an update dictation is ready at once instead of reading
the known clip for minutes while a recorded call's parts wait (and, with the
server busy at start-up, perhaps choosing slower).

The choice is kept in a small file in HP_AI_STATE_DIR (a volume on a
server), under a key of everything it depends on: the model's files (size
and time), whisper.cpp's build (its stamp), this processor (its model, flags
and the CPUs this process may use), the settings the check tries, the check
itself (its code, clip and expected words: CHECKED_BY, by their contents)
and how whisper.cpp is run. Any change makes a new check. Only a settled choice is kept (every setting tried
finished, and one read right): a check that could not finish, or found
nothing reading right, is made again at the next start. A choice that went
wrong (the engine checks again without whisper.cpp) is forgotten.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import logging
import os
from collections.abc import Callable
from pathlib import Path
from typing import Any

from . import check
from .check import COMPUTES, Choice
from .cpp import COMPUTE as CPP_COMPUTE
from .cpp import Cpp, cpus

log = logging.getLogger(__name__)

FILE = "speech-check.json"
# What makes the check what it is (its code with the words it expects, its
# clip) and how whisper.cpp is run: a change to any makes a new check.
CHECKED_BY = (Path(check.__file__), check.CLIP, Path(__file__).with_name("cpp.py"))


def processor(cpuinfo: Path = Path("/proc/cpuinfo")) -> str:
    """This processor's model name and flags (its first CPU's), "" when unknown."""
    try:
        text = cpuinfo.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    wanted = {}
    for line in text.splitlines():
        name, _, value = line.partition(":")
        name = name.strip()
        if name in ("vendor_id", "model name", "flags") and name not in wanted:
            wanted[name] = value.strip()
        if not line.strip() and wanted:
            break  # the first CPU's only
    return json.dumps(wanted, sort_keys=True)


def _file_stamp(path: Path) -> list[Any]:
    try:
        st = path.stat()
    except OSError:
        return [path.name, None]
    return [path.name, st.st_size, st.st_mtime_ns]


def _contents(path: Path) -> list[Any]:
    try:
        return [path.name, hashlib.sha256(path.read_bytes()).hexdigest()]
    except OSError:
        return [path.name, None]


def key(
    folder: Path,
    cpp: Cpp | None,
    cpuinfo: Path = Path("/proc/cpuinfo"),
    checked_by: tuple[Path, ...] = CHECKED_BY,
) -> str:
    """What the choice depends on, as one digest."""
    parts: dict[str, Any] = {
        "check": [_contents(p) for p in checked_by],
        "model": _file_stamp(folder / "model.bin"),
        "processor": processor(cpuinfo),
        "cpus": cpus(),
        "settings": [list(check.settings_for(check.vendor(cpuinfo))), check.FAST_ENOUGH, check.KEEPS_UP],
        "cpp": None,
    }
    if cpp is not None:
        try:
            build = (cpp.home / "VERSION").read_text(encoding="utf-8").strip()
        except OSError:
            build = ""
        parts["cpp"] = [
            build,
            _file_stamp(cpp.home / "bin" / "whisper-cli"),
            _file_stamp(cpp.model),
            _file_stamp(cpp.vad),
            cpp.threads(cpus()),
        ]
    return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()


class Memory:
    """The choice kept in folder (a missing or unwritable folder: nothing is kept)."""

    def __init__(self, folder: Path) -> None:
        self.path = folder / FILE

    def load(self, want: str) -> Choice | None:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if not isinstance(data, dict) or data.get("key") != want:
            return None
        name, env, compute = data.get("name"), data.get("env"), data.get("compute")
        if not isinstance(name, str) or compute not in (*COMPUTES, CPP_COMPUTE) or not isinstance(env, dict):
            return None
        if not all(isinstance(k, str) and isinstance(v, str) for k, v in env.items()):
            return None
        return Choice(name, dict(env), compute)

    def save(self, at: str, choice: Choice) -> None:
        body = json.dumps({"key": at, "name": choice.name, "env": choice.env, "compute": choice.compute})
        tmp = self.path.with_suffix(".tmp")
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp.write_text(body, encoding="utf-8")
            os.replace(tmp, self.path)
        except OSError:
            log.warning(
                "the speech check's choice could not be kept: it is made again at the next start",
                exc_info=True,
            )

    def forget(self) -> None:
        with contextlib.suppress(OSError):
            self.path.unlink()


def remembered(
    choose: Callable[..., Choice],
    memory: Memory | None,
    cpp: Cpp | None,
    cpuinfo: Path = Path("/proc/cpuinfo"),
) -> Callable[..., Choice]:
    """choose (the check, as the engine's prepare), answered from memory when
    it holds a choice for this very model, build and processor. Asked without
    whisper.cpp (cpp=None: it went wrong), the kept choice is forgotten and the
    check made afresh. No memory: choose itself."""
    if memory is None:
        return choose

    def prepare(folder: Path, **kw: Any) -> Choice:
        if "cpp" in kw:  # checked again after the choice went wrong
            memory.forget()
            return choose(folder, **kw)
        at = key(folder, cpp, cpuinfo)
        kept = memory.load(at)
        if kept is not None:
            log.info("speech model settings remembered from an earlier check", extra={"setting": kept.name})
            return kept
        choice = choose(folder, **kw)
        if choice.sure and choice.compute is not None and choice.name not in ("unchecked", "none"):
            memory.save(at, choice)
        return choice

    prepare.choose = choose  # type: ignore[attr-defined] # what it answers for (the worker's test)
    return prepare
