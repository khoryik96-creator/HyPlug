"""Which speech model dictation uses, and where its files are. Kept apart
from engine.py so that reading the settings, and fetching the model, never
load the speech engine."""

from __future__ import annotations

import os
from pathlib import Path

# The speech models dictation can use: turbo (the most accurate a server's
# CPU reads in good time, about 2 GB of memory while in use), small (lighter,
# about 0.5 GB, weaker with accents) and tiny (tests only).
MODELS = ("turbo", "small", "tiny")
DEFAULT = "turbo"


def model_name(env: dict[str, str] | None = None) -> str:
    """HP_AI_DICTATION_MODEL: turbo (default), small or tiny."""
    env = dict(os.environ) if env is None else env
    name = env.get("HP_AI_DICTATION_MODEL", "").strip().lower() or DEFAULT
    if name not in MODELS:
        raise ValueError(f"HP_AI_DICTATION_MODEL must be one of {', '.join(MODELS)}, not {name!r}")
    return name


def default_folder(env: dict[str, str] | None = None) -> Path:
    """HP_AI_DICTATION_MODEL_DIR, else ai/.models/whisper-<model> in a
    checkout (where `task setup` puts it)."""
    env = dict(os.environ) if env is None else env
    chosen = env.get("HP_AI_DICTATION_MODEL_DIR", "").strip()
    if chosen:
        return Path(chosen)
    return Path(__file__).resolve().parents[3] / ".models" / f"whisper-{model_name(env)}"
