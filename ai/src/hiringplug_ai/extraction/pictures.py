"""What the pictures inside a Word file or a PDF say: a table of rates pasted
in as a screenshot, which the document's own text has nothing of. Asked for by
who needs it (jobs/read_terms.py): each picture is another run of Tesseract.
"""

from __future__ import annotations

import contextlib
import io
import time
import zipfile
from collections.abc import Iterator
from typing import Any

from .limits import DocumentRejectedError, Limits
from .ocr import OcrEngine, render_page
from .sniff import sniff
from .zipsafety import validate_zip

MOST = 5  # pictures read, the largest first
SMALLEST = 8000  # bytes, in a Word file: a smaller picture is a logo or an icon
COVERS = 0.04  # of a PDF's page: likewise
WRITTEN_ON = 20  # letters over a PDF's picture: it is the page's background, or a scan already read
SECONDS = 45  # for all of them; what is read by then is what there is


def pictures_text(data: bytes, ocr: OcrEngine | None, limits: Limits, *, seen: tuple[int, ...] = ()) -> str:
    """The text in the file's pictures; "" for a file with none, or that cannot be read. seen: a PDF's
    pages (from 1) that were read as pictures whole."""
    if ocr is None or not ocr.available():
        return ""
    out: list[str] = []
    ends = time.monotonic() + SECONDS
    kind = sniff(data)
    if kind not in ("docx", "pdf"):
        return ""
    found = _in_word(data, limits) if kind == "docx" else _in_pdf(data, limits, frozenset(seen), ends)
    with contextlib.suppress(Exception):  # what the file says without them stands
        for picture in found:
            if time.monotonic() > ends:
                break
            with contextlib.suppress(DocumentRejectedError):  # a drawing (EMF), or it takes too long
                out.append((ocr.read_image(picture, limits, grid=True) or "").strip())
    return "\n\n".join(t for t in out if t)


def _in_word(data: bytes, limits: Limits) -> Iterator[bytes]:
    validate_zip(data, limits, "Word document")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        found = [i for i in z.infolist() if i.filename.startswith("word/media/") and i.file_size >= SMALLEST]
        for info in sorted(found, key=lambda i: -i.file_size)[:MOST]:
            yield z.read(info)


def _in_pdf(data: bytes, limits: Limits, seen: frozenset[int], ends: float) -> Iterator[bytes]:
    import pdfplumber  # noqa: PLC0415

    found: list[tuple[float, int, tuple[float, ...]]] = []  # its share of the page, the page, its place there
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for number, page in enumerate(pdf.pages[: limits.max_pdf_pages], 1):
            if number in seen:
                continue
            if time.monotonic() > ends:
                break
            for image in page.images:
                box = _place(image, page)
                share = (box[2] - box[0]) * (box[3] - box[1])
                if share >= COVERS and not _written_on(image, page):
                    found.append((share, number, box))
            page.close()  # what was read of it is not kept in memory
    for _, number, box in sorted(found, reverse=True)[:MOST]:
        page_picture = render_page(data, number, limits)
        if page_picture is None:
            continue
        width, height = page_picture.size
        crop = page_picture.crop((box[0] * width, box[1] * height, box[2] * width, box[3] * height))
        png = io.BytesIO()
        crop.save(png, "PNG")
        yield png.getvalue()


def _place(image: dict[str, Any], page: Any) -> tuple[float, ...]:
    """Where a picture is on its page as it is drawn (cropped, when the file crops it), each side as a
    share of the page's."""
    whole, shown = ([float(v) for v in box] for box in (page.mediabox, page.cropbox))
    x0, top = max(whole[0], shown[0]), max(whole[1], shown[1])
    x1, bottom = min(whole[2], shown[2]), min(whole[3], shown[3])
    if x1 <= x0 or bottom <= top:  # a crop outside the page: none
        x0, top, x1, bottom = whole
    sides = (
        (float(image["x0"]) - x0) / (x1 - x0),
        (float(image["top"]) - top) / (bottom - top),
        (float(image["x1"]) - x0) / (x1 - x0),
        (float(image["bottom"]) - top) / (bottom - top),
    )
    return tuple(min(1.0, max(0.0, side)) for side in sides)


def _written_on(image: dict[str, Any], page: Any) -> bool:
    over = sum(
        1
        for c in page.chars
        if image["x0"] <= (c["x0"] + c["x1"]) / 2 <= image["x1"]
        and image["top"] <= (c["top"] + c["bottom"]) / 2 <= image["bottom"]
        and c["text"].strip()
    )
    return over >= WRITTEN_ON
