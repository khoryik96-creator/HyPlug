"""The meaning model: MongoDB's mdbr-leaf-ir (Apache 2.0), as ONNX, on the CPU.

It turns a text into 384 numbers; texts that mean the same thing get close
numbers, whatever their words. The model's own reading (its tokens' mean,
then its trained last layer, 768 numbers) is cut to its first 384, which it
was trained to keep its meaning in: the size the database keeps. It is
trained for search: a search (or a job, which is a search for people) is
read with a short instruction in front, and a CV as it is. On a recruiter
bench written after the rules were tuned (IT, finance, sales, marketing,
operations and HR CVs against jobs) it ranked the
right people first more often than all-MiniLM-L6-v2, which it replaced
(0.877 against 0.835), at the same speed and size, so a first read-through
of every CV still fits an ordinary computer.
"""

from __future__ import annotations

import logging
import os
import threading
from collections.abc import Sequence
from pathlib import Path

import numpy as np

from .folder import default_folder

log = logging.getLogger(__name__)

# The reading rules' version (recruiter.py, families.py, passages.py): raise it
# when they change, and every candidate is read again with the new rules.
READING = 6
# The model itself (its files' version): a text read as it is, without the
# reading rules (call outcomes), reads the same whatever READING is.
WEIGHTS = "mdbr-leaf-ir@4262131b"
# Reported with every result: vectors of another model (or other rules) are
# never compared; a new name makes the app read everyone again.
NAME = f"{WEIGHTS}/r{READING}"
DIMENSIONS = 384
OUTPUT = "sentence_embedding"  # the model's finished reading (768 numbers, unit length)
MAX_TOKENS = 512  # the model's own limit; longer texts are cut
BATCH = 32
# Put in front of what is searched for (a search, a job), never of what is
# searched (a CV, a call): the model was trained that way.
QUERY = "Represent this sentence for searching relevant passages: "


class MeaningModel:
    """Thread-safe: the worker's slots share one."""

    def __init__(self, folder: Path) -> None:
        # Loaded here, not when the module is imported: a worker on a computer
        # the ONNX runtime does not support still runs, without this search.
        import onnxruntime as ort  # type: ignore[import-untyped]  # noqa: PLC0415
        from tokenizers import Tokenizer  # noqa: PLC0415

        self._tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self._tokenizer.enable_truncation(MAX_TOKENS)
        self._tokenizer.enable_padding()
        options = ort.SessionOptions()
        # Half the cores at most: the background read-through must leave room
        # for reading CVs and for the database; no spinning while idle.
        options.intra_op_num_threads = max(1, min(4, (os.cpu_count() or 2) // 2))
        options.inter_op_num_threads = 1
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self._session = ort.InferenceSession(
            str(folder / "model.onnx"), options, providers=["CPUExecutionProvider"]
        )
        self._inputs = {i.name for i in self._session.get_inputs()}
        self._lock = threading.Lock()  # the tokenizer's padding settings are shared state

    def embed(self, texts: Sequence[str], *, query: bool = False) -> np.ndarray:
        """One unit-length row of 384 numbers per text (the model's reading, cut).
        query: the texts are what is searched for (a search or a job)."""
        if not texts:
            return np.zeros((0, DIMENSIONS), dtype=np.float32)
        if query:
            texts = [QUERY + t for t in texts]
        # Read in batches of texts of about the same length (a batch is padded
        # to its longest), then put back in the order asked for.
        order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
        ordered = [texts[i] for i in order]
        out = []
        for start in range(0, len(ordered), BATCH):
            with self._lock:
                encoded = self._tokenizer.encode_batch([t or " " for t in ordered[start : start + BATCH]])
            ids = np.array([e.ids for e in encoded], dtype=np.int64)
            mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)
            feed = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in self._inputs:
                feed["token_type_ids"] = np.zeros_like(ids)
            # The finished reading, not the tokens' mean before the model's
            # last (trained) layer: cut to DIMENSIONS, then unit length again.
            [finished] = self._session.run([OUTPUT], feed)
            kept = finished[:, :DIMENSIONS]
            norms = np.linalg.norm(kept, axis=1, keepdims=True)
            out.append(kept / np.maximum(norms, 1e-9))
        rows = np.vstack(out).astype(np.float32)
        result = np.empty_like(rows)
        result[order] = rows
        return result


_loaded: dict[Path, MeaningModel] = {}
_loading = threading.Lock()


FILES = ("model.onnx", "model.onnx_data", "tokenizer.json")  # model.onnx_data: its weights, beside it


def installed(folder: Path) -> bool:
    return all((folder / name).is_file() for name in FILES)


def load(folder: Path | None = None) -> MeaningModel | None:
    """The model in folder (loaded once), or None when it is not installed."""
    folder = folder or default_folder()
    with _loading:
        if folder not in _loaded:
            if not installed(folder):
                return None
            try:
                _loaded[folder] = MeaningModel(folder)
            except ImportError as e:
                log.warning("search by meaning is off: the ONNX runtime cannot be loaded here (%s)", e)
                return None
        return _loaded[folder]


def as_list(vector: np.ndarray) -> list[float]:
    """A vector for a job message: rounded (five places keep its meaning) to keep messages small."""
    return [round(float(x), 5) for x in vector]
