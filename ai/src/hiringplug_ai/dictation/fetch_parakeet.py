"""Downloads the fast English reader (parakeet.py), pinned and checked as
Whisper's files are (fetch.py):

    uv run python -m hiringplug_ai.dictation.fetch_parakeet [folder]

NVIDIA's Parakeet TDT 0.6b v2, converted to 8-bit ONNX by istupakov, under
the Creative Commons Attribution 4.0 licence (commercial use allowed, NVIDIA
credited: LICENCE.txt, written beside it, and Settings > System). Fetched
only where dictation reads with the turbo model: a server with a lighter one,
or a test's, reads with that alone. Run by `task setup` and when the AI
worker's image is built.
"""

from __future__ import annotations

import sys
from pathlib import Path

from .fetch import download
from .folder import DEFAULT, model_name, parakeet_folder

REPO = ("istupakov/parakeet-tdt-0.6b-v2-onnx", "5493f90c6c3e427f793f61f4529a9d4038c54ca6")
FILES = {
    "config.json": "eaab520009b972fb278a2ecdadb80661031aac7d14cda8b23b6a89eefe1ddd1c",
    "vocab.txt": "ec182b70dd42113aff6c5372c75cac58c952443eb22322f57bbd7f53977d497d",
    "encoder-model.int8.onnx": "cae99be49f7c3534ca5325aa268a824cea7892041683d52e2827d6797b1da93f",
    "decoder_joint-model.int8.onnx": "6f7419a468f5d001f29d80ff0fbaf11974232e92de5de69e98ac3b1598a527f4",
}
LICENCE = f"""NVIDIA Parakeet TDT 0.6b v2 (https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2)
Copyright NVIDIA Corporation. Licensed under the Creative Commons Attribution
4.0 International licence (https://creativecommons.org/licenses/by/4.0/).
Changed: converted to ONNX with 8-bit weights by istupakov
(https://huggingface.co/{REPO[0]}, revision {REPO[1]}).
"""


def installed(folder: Path) -> bool:
    """Whether its files are all there (not checked: fetch checks)."""
    return all((folder / f).is_file() for f in FILES)


def fetch(folder: Path) -> list[str]:
    """Downloads what is missing or wrong; returns the files fetched."""
    fetched = download(folder, [(*REPO, file, want) for file, want in FILES.items()])
    (folder / "LICENCE.txt").write_text(LICENCE, encoding="utf-8")
    return fetched


def main() -> None:
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else parakeet_folder()
    name = model_name()
    if name != DEFAULT:
        print(f"fast English reader not fetched: dictation reads with the {name} model alone")
        return
    fetched = fetch(folder)
    done = f"fetched {', '.join(fetched)}" if fetched else "already there"
    print(f"fast English reader in {folder}: {done}")


if __name__ == "__main__":
    main()
