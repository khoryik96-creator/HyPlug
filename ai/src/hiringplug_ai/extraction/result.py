"""The outcome of reading one document."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

Status = Literal["extracted", "needs_ocr", "failed"]


@dataclass(frozen=True)
class Extraction:
    status: Status
    text: str | None
    page_count: int | None
    extractor: str
    warnings: list[str] = field(default_factory=list)
    error: str | None = None
    links: list[str] = field(default_factory=list)  # behind the text (PDF link annotations)
    scanned: tuple[int, ...] = ()  # the PDF's pages read as pictures (from 1), or that could not be
    refused: bool = False  # unsafe, too long or damaged: nothing else of it is to be read either
