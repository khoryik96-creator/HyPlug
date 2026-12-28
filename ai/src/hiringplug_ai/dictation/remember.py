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

For the program that only reads calls (call_reader.py) it is kept beside it
that the fast reader's models all read right (parakeet.py), so that one
started again reads after seconds. Nothing else about them is kept: read
wrong, or not finished, the check is made again at the next start.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import logging
import os
from collections.abc import Callable
from importlib import metadata
from pathlib import Path
from typing import Any

from . import check
from .check import COMPUTES, Choice
from .cpp import COMPUTE as CPP_COMPUTE
from .cpp import Cpp, cpus
from .parakeet import Checked
from .parakeet_models import CHINESE, ENGLISH, MALAYSIAN

log = logging.getLogger(__name__)

FILE = "speech-check.json"
# What makes the check what it is (its code with the words it expects, its
# clip) and how whisper.cpp is run: a change to any makes a new check.
CHECKED_BY = (Path(check.__file__), check.CLIP, Path(__file__).with_name("cpp.py"))

FAST_FILE = "fast-reader-check.json"
FAST_CHECKED_BY = (
    Path(check.__file__),
    check.CLIP,
    *(
        Path(__file__).with_name(f"{name}.py")
        for name in ("parakeet", "parakeet_check", "parakeet_models", "chinese_reader")
    ),
)
FAST_READS_WITH = ("onnxruntime", "onnx-asr", "numpy")
READERS = (ENGLISH, MALAYSIAN, CHINESE)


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
    return _digest(parts)


def _digest(parts: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()


def _kept(path: Path, want: str) -> dict[str, Any] | None:
    """What the file holds, if it was kept under this key."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) and data.get("key") == want else None


def _keep(path: Path, body: dict[str, Any]) -> None:
    tmp = path.with_suffix(".tmp")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp.write_text(json.dumps(body), encoding="utf-8")
        os.replace(tmp, path)
    except OSError:
        log.warning("the speech check could not be kept: it is made again at the next start", exc_info=True)


class Memory:
    """The choice kept in folder (a missing or unwritable folder: nothing is kept)."""

    def __init__(self, folder: Path) -> None:
        self.path = folder / FILE

    def load(self, want: str) -> Choice | None:
        data = _kept(self.path, want)
        if data is None:
            return None
        name, env, compute = data.get("name"), data.get("env"), data.get("compute")
        if not isinstance(name, str) or compute not in (*COMPUTES, CPP_COMPUTE) or not isinstance(env, dict):
            return None
        if not all(isinstance(k, str) and isinstance(v, str) for k, v in env.items()):
            return None
        return Choice(name, dict(env), compute)

    def save(self, at: str, choice: Choice) -> None:
        _keep(self.path, {"key": at, "name": choice.name, "env": choice.env, "compute": choice.compute})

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


def fast_key(folder: Path, cpuinfo: Path = Path("/proc/cpuinfo")) -> str:
    """What the fast reader's check depends on, as one digest."""
    files = sorted(p for p in folder.rglob("*") if p.is_file())
    return _digest(
        {
            "check": [_contents(p) for p in FAST_CHECKED_BY],
            "models": [[str(p.relative_to(folder)), _file_stamp(p)] for p in files],
            "processor": processor(cpuinfo),
            "reads_with": [_version(name) for name in FAST_READS_WITH],
        }
    )


def _version(package: str) -> str:
    try:
        return metadata.version(package)
    except metadata.PackageNotFoundError:
        return ""


def fast_check(checked: Checked, state_dir: Path | None, cpuinfo: Path = Path("/proc/cpuinfo")) -> Checked:
    """checked (the fast reader's check), not made again while all of its
    models are known to have read right and nothing it depends on has changed."""
    if state_dir is None:
        return checked
    path = state_dir / FAST_FILE

    def remembering(folder: Path, timeout: float) -> dict[str, bool]:
        at = fast_key(folder, cpuinfo)
        if _kept(path, at) is not None:
            log.info("the fast English reader read right in an earlier check here")
            return dict.fromkeys(READERS, True)
        found = checked(folder, timeout)
        if all(found.get(name) for name in READERS):
            _keep(path, {"key": at})
        return found

    return remembering
