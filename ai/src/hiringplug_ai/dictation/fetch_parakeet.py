"""Downloads the fast English reader (parakeet.py), pinned and checked as
Whisper's files are (fetch.py):

    uv run python -m hiringplug_ai.dictation.fetch_parakeet [folder]

NVIDIA's Parakeet TDT 0.6b v2, converted to 8-bit ONNX by istupakov, under
the Creative Commons Attribution 4.0 licence (commercial use allowed, NVIDIA
credited: LICENCE.txt, written beside it, and Settings > System). In folders
inside it, two small ones, both Apache 2.0: the model that hears Malay, and
the Malay and Chinese words in an English call (Scicom's Tiny Malaysian STT
Transducer), and the one that reads Chinese (the CTC half of FunAudioLLM's
Fun-ASR-Nano, converted to 8-bit ONNX by csukuangfj). Fetched only where
dictation reads with the turbo model: a server with a lighter one, or a
test's, reads with that alone. Run by `task setup` and when the AI
worker's image is built: the worker itself never downloads anything.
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

MALAYSIAN_REPO = ("Scicom-intl/Tiny-Malaysian-STT-Transducer", "2468e86fe1110cf9ce546ec97a5923b30db9183e")
MALAYSIAN_FILES = {
    "encoder.int8.onnx": "74b67d9650ab7f6d4452c2fde0a0a63637ca2fd3b66048f4c94a40dd39f8267c",
    "decoder.int8.onnx": "4402a37175b5e3c3c0c0c043757a491dd20e67347c55d90d3d3e0dec9b7a842e",
    "joiner.int8.onnx": "10c7a3acb2af86c36d26c8d4d37318ef9c546bb8707db9c0e6e47943d68522fe",
    "tokens.txt": "5e45859f93c2ee11bbc52cd8394a1c845814f7110fb25b25b68441187d585604",
}
MALAYSIAN_LICENCE = f"""Tiny Malaysian STT Transducer
(https://huggingface.co/{MALAYSIAN_REPO[0]}, revision {MALAYSIAN_REPO[1]})
by Scicom. Licensed under the Apache License, Version 2.0
(https://www.apache.org/licenses/LICENSE-2.0). Unchanged.
"""

CHINESE_REPO = (
    "csukuangfj/sherpa-onnx-sense-voice-funasr-nano-int8-2025-12-17",
    "ebb95fbda2a034d9a8f3b2d2cba32c104b60bed3",
)
CHINESE_FILES = {
    "model.int8.onnx": "9dc6e72aa8bc6f5966cf2857a0ce3a425b1d72e91500e147d66329f407c017a1",
    "tokens.txt": "2db4bb25d046e8849e336c9465e248e1694914d996c58c71bdeca18cfb722992",
}
CHINESE_LICENCE = f"""Fun-ASR-Nano-2512 (https://huggingface.co/FunAudioLLM/Fun-ASR-Nano-2512)
by FunAudioLLM. Licensed under the Apache License, Version 2.0
(https://www.apache.org/licenses/LICENSE-2.0).
Changed: its CTC half alone, converted to ONNX with 8-bit weights by csukuangfj
(https://huggingface.co/{CHINESE_REPO[0]}, revision {CHINESE_REPO[1]}).
"""


def malaysian_folder(folder: Path) -> Path:
    """The folder ONNX Runtime's reader (onnx-asr) is given: it looks for the files one folder further in."""
    return folder / "malaysian"


def chinese_folder(folder: Path) -> Path:
    return folder / "chinese"


def installed(folder: Path, *, malaysian: bool = False, chinese: bool = False) -> bool:
    """Whether its files (malaysian, chinese: that small one's) are all there (not checked: fetch checks)."""
    there, files = folder, FILES
    if malaysian:
        there, files = malaysian_folder(folder) / "model", MALAYSIAN_FILES
    elif chinese:
        there, files = chinese_folder(folder), CHINESE_FILES
    return all((there / file).is_file() for file in files)


def fetch(folder: Path) -> list[str]:
    """Downloads what is missing or wrong; returns the files fetched."""
    fetched: list[str] = []
    for there, repo, files, licence in (
        (folder, REPO, FILES, LICENCE),
        (malaysian_folder(folder) / "model", MALAYSIAN_REPO, MALAYSIAN_FILES, MALAYSIAN_LICENCE),
        (chinese_folder(folder), CHINESE_REPO, CHINESE_FILES, CHINESE_LICENCE),
    ):
        fetched += download(there, [(*repo, file, want) for file, want in files.items()])
        (there / "LICENCE.txt").write_text(licence, encoding="utf-8")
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
