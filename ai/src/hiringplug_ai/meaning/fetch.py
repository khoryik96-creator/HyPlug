"""Downloads the meaning model, pinned and checked:

    uv run python -m hiringplug_ai.meaning.fetch [folder]

The files come from Hugging Face at a fixed revision and are kept only when
their SHA-256 is the one below, so the model cannot change under the app.
Run by `task setup` and when the AI worker's image is built.
"""

from __future__ import annotations

import hashlib
import sys
from pathlib import Path

import httpx

from .folder import default_folder

REPO = "MongoDB/mdbr-leaf-ir"
REVISION = "4262131b32c3182bd06e67e92ae69d7bd66e0c5c"
FILES = {
    "model.onnx": ("onnx/model.onnx", "9546f40fdbf194103951b7dd3bbf82a14489cab8cc55e9540c13f1dce957573f"),
    # The weights, which model.onnx reads from beside it.
    "model.onnx_data": (
        "onnx/model.onnx_data",
        "c509bc3c7759c3d851cf610b02b47908e5456f334c19743fa74b1a4cee8fdc27",
    ),
    "tokenizer.json": ("tokenizer.json", "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0"),
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def fetch(folder: Path) -> list[str]:
    """Downloads what is missing or wrong; returns the files fetched."""
    folder.mkdir(parents=True, exist_ok=True)
    fetched = []
    for name, (remote, want) in FILES.items():
        target = folder / name
        if target.is_file() and sha256(target) == want:
            continue
        url = f"https://huggingface.co/{REPO}/resolve/{REVISION}/{remote}"
        partial = target.with_suffix(target.suffix + ".part")
        with httpx.stream("GET", url, follow_redirects=True, timeout=120) as response:
            response.raise_for_status()
            with partial.open("wb") as out:
                for chunk in response.iter_bytes(1 << 20):
                    out.write(chunk)
        got = sha256(partial)
        if got != want:
            partial.unlink(missing_ok=True)
            raise RuntimeError(f"{name}: SHA-256 {got} is not the pinned {want}; not kept")
        partial.replace(target)
        fetched.append(name)
    return fetched


def main() -> None:
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else default_folder()
    fetched = fetch(folder)
    print(f"meaning model in {folder}: " + (f"fetched {', '.join(fetched)}" if fetched else "already there"))


if __name__ == "__main__":
    main()
