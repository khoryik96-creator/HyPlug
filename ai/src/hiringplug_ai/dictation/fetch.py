"""Downloads dictation's speech model, pinned and checked:

    uv run python -m hiringplug_ai.dictation.fetch [folder]

HP_AI_DICTATION_MODEL picks it (turbo, small or tiny). The files come from
Hugging Face at a fixed revision and are kept only when their SHA-256 is the
one below, so the model cannot change under the app: the model converted for
faster-whisper, the same model for whisper.cpp (GGML), and the speech finder
whisper.cpp skips silences with (Silero VAD). Every one is MIT licensed
(OpenAI's Whisper, Silero's VAD). Run by `task setup` and when the AI
worker's image is built.
"""

from __future__ import annotations

import hashlib
import sys
from pathlib import Path

import httpx

from .folder import default_folder, model_name

# name: (repository, revision, {file: SHA-256})
MODELS: dict[str, tuple[str, str, dict[str, str]]] = {
    "turbo": (
        "dropbox-dash/faster-whisper-large-v3-turbo",
        "0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf",
        {
            "config.json": "b0253ea6c0d3bea6b1e19e91a02acfd3b53f4467362efcb5a3e6b16c9b3a9b7e",
            "preprocessor_config.json": "7ccc62c6f2765af1f3b46c00c9b5894426835a05021c8b9c01eecb6dfb542711",
            "tokenizer.json": "297b13372ac43916285644fb9687add3cc62ee2a1adb60da3dc25cc94c1871fd",
            "vocabulary.json": "c69260f2ab26d659b7c398f9a2b2b48ed0df16c3b47d7326782fd9cba71690c1",
            "model.bin": "e76620f83d5f5b69efd3d87e3dc180c1bd21df9fbebacfd4335e5e1efcc018da",
        },
    ),
    "small": (
        "Systran/faster-whisper-small",
        "536b0662742c02347bc0e980a01041f333bce120",
        {
            "config.json": "b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828",
            "tokenizer.json": "fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab",
            "vocabulary.txt": "34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913",
            "model.bin": "3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671",
        },
    ),
    "tiny": (
        "Systran/faster-whisper-tiny",
        "d90ca5fe260221311c53c58e660288d3deb8d356",
        {
            "config.json": "a73a28cdfe1c43ccc7202fa333d1f89c202477271407ae9a7f19afa52039cac8",
            "tokenizer.json": "fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab",
            "vocabulary.txt": "34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913",
            "model.bin": "dcb76c6586fc06cbdac6dd21f14cfd129cc4cdd9dce19bf4ffa62e59cbe6e6d1",
        },
    ),
}

# The same models for whisper.cpp (cpp.py), in GGML's format: turbo with 8-bit
# weights (half the size, as accurate), and the speech finder. 8-bit is read
# 1.5 times as fast as 5-bit where the processor has AVX-512 (as the owner's
# server does: its 8-bit sums are done in one step), and as fast with AVX2.
GGML_REPO = ("ggerganov/whisper.cpp", "5359861c739e955e79d9a303bcbc70fb988958b1")
GGML: dict[str, tuple[str, str]] = {
    "turbo": (
        "ggml-large-v3-turbo-q8_0.bin",
        "317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1",
    ),
    "small": ("ggml-small-q5_1.bin", "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb"),
    "tiny": ("ggml-tiny.bin", "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21"),
}
VAD_REPO = ("ggml-org/whisper-vad", "9ffd54a1e1ee413ddf265af9913beaf518d1639b")
VAD = ("ggml-silero-v5.1.2.bin", "29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf")


def sources(name: str) -> list[tuple[str, str, str, str]]:
    """Every file of the model (repository, revision, file, SHA-256)."""
    repo, revision, files = MODELS[name]
    got = [(repo, revision, file, want) for file, want in files.items()]
    got.append((*GGML_REPO, *GGML[name]))
    got.append((*VAD_REPO, *VAD))
    return got


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def installed(folder: Path, name: str) -> bool:
    """Whether the model's files are all there (not checked: fetch checks)."""
    return all((folder / f).is_file() for f in MODELS[name][2])


def fetch(folder: Path, name: str) -> list[str]:
    """Downloads what is missing or wrong; returns the files fetched."""
    return download(folder, sources(name))


def download(folder: Path, files: list[tuple[str, str, str, str]]) -> list[str]:
    """Fetches the files (repository, revision, file, SHA-256) missing from folder
    or not the ones pinned; none is kept whose SHA-256 differs."""
    folder.mkdir(parents=True, exist_ok=True)
    fetched = []
    for repo, revision, file, want in files:
        target = folder / file
        if target.is_file() and sha256(target) == want:
            continue
        url = f"https://huggingface.co/{repo}/resolve/{revision}/{file}"
        partial = target.with_suffix(target.suffix + ".part")
        with httpx.stream("GET", url, follow_redirects=True, timeout=600) as response:
            response.raise_for_status()
            with partial.open("wb") as out:
                for chunk in response.iter_bytes(1 << 20):
                    out.write(chunk)
        got = sha256(partial)
        if got != want:
            partial.unlink(missing_ok=True)
            raise RuntimeError(f"{file}: SHA-256 {got} is not the pinned {want}; not kept")
        partial.replace(target)
        fetched.append(file)
    return fetched


def main() -> None:
    name = model_name()
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else default_folder()
    fetched = fetch(folder, name)
    print(
        f"dictation model ({name}) in {folder}: "
        + (f"fetched {', '.join(fetched)}" if fetched else "already there")
    )


if __name__ == "__main__":
    main()
