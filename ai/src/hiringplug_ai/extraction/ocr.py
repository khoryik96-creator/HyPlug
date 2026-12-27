"""OCR for scanned pages: render with PDFium, read with Tesseract.

Bounded like everything else: at most `max_ocr_pages`, a per-page timeout,
an overall deadline, and a pixel limit per rendered page. Pages that are
visibly blank are reported as blank, not as "unreadable".

Sideways or upside-down scans: when a page reads as (almost) no words, it is
read again turned 90, 180 and 270 degrees, and the clearly best reading wins.
"""

from __future__ import annotations

import io
import os
import re
import shutil
import time
from dataclasses import dataclass, field
from typing import Any, Protocol

from ..pdfium import ONE_AT_A_TIME
from .limits import DocumentRejectedError, Limits
from .ocr_grid import LARGER, ReadWord, read_tables
from .ocr_layout import APART, ROWS, by_column, cells_apart, in_pieces, without_scraps, words


@dataclass
class OcrPages:
    texts: dict[int, str] = field(default_factory=dict)  # page number (1-based) -> text
    blank: set[int] = field(default_factory=set)
    skipped: list[int] = field(default_factory=list)  # not attempted, or not in time
    slow: bool = False  # Tesseract ran out of time on a page


class OcrEngine(Protocol):
    @property
    def name(self) -> str: ...

    def available(self) -> bool: ...

    def read_pdf_pages(
        self, data: bytes, pages: list[int], limits: Limits, *, grid: bool = False
    ) -> OcrPages: ...

    def read_image(self, data: bytes, limits: Limits, *, grid: bool = False) -> str | None: ...


# Pictures taken are these (Pillow's names); others are refused.
IMAGE_FORMATS = frozenset({"PNG", "JPEG", "MPO", "TIFF", "BMP", "WEBP", "HEIF"})
# A picture narrower than this is enlarged first: Tesseract reads small text
# badly (a phone screenshot of a CV is often under 1,000 pixels wide).
MIN_OCR_WIDTH = 1600


# What a file says when Tesseract ran out of time on it: the file is fine, the server was busy.
TOOK_TOO_LONG = "Reading this scan or picture took too long. Try again in a few minutes."
# The share of a page's words its reading by cells must keep to stand for the plain one.
KEPT = 0.75


class OcrTimeoutError(RuntimeError):
    """Tesseract did not finish a page in its time."""


def _on_white(image: Any) -> Any:
    """A picture with see-through parts laid on white, as it is seen: turned to greys as it is, what
    shows through is black and hides the words."""
    if image.mode not in ("RGBA", "LA", "PA") and "transparency" not in image.info:
        return image
    from PIL import Image  # noqa: PLC0415

    seen = image.convert("RGBA")
    page = Image.new("RGBA", seen.size, "white")
    page.alpha_composite(seen)
    return page.convert("RGB")


class TesseractOcr:
    """Tesseract via pytesseract. `languages` like "eng" or "eng+msa"."""

    def __init__(self, languages: str = "eng", binary: str = "tesseract") -> None:
        self.languages = languages
        self.binary = binary
        # One thread per Tesseract: the worker reads several files at once,
        # and each Tesseract's threads for every core fight over them (three
        # receipts took 90 seconds together, 0.3 each this way). The process
        # environment is what pytesseract's Tesseract runs with.
        os.environ.setdefault("OMP_THREAD_LIMIT", "1")

    @property
    def name(self) -> str:
        try:
            import pytesseract  # noqa: PLC0415 - optional at import time

            return f"tesseract@{pytesseract.get_tesseract_version()}"
        except Exception:  # noqa: BLE001 - version is informational only
            return "tesseract"

    def available(self) -> bool:
        return shutil.which(self.binary) is not None

    def read_pdf_pages(
        self, data: bytes, pages: list[int], limits: Limits, *, grid: bool = False
    ) -> OcrPages:
        """The pages' text; a page that takes too long is among the skipped, the others kept. grid: a
        table with lines drawn round its cells is read cell by cell (ocr_grid.py)."""
        import pypdfium2  # noqa: PLC0415
        import pytesseract  # noqa: PLC0415

        pytesseract.pytesseract.tesseract_cmd = self.binary
        result = OcrPages()
        deadline = time.monotonic() + limits.ocr_total_deadline_seconds
        with ONE_AT_A_TIME:
            document = pypdfium2.PdfDocument(data)
        try:
            for position, number in enumerate(pages):
                if position >= limits.max_ocr_pages or time.monotonic() > deadline:
                    result.skipped.extend(pages[position:])
                    break
                image = _render(document, number, limits)
                if image is None:
                    result.skipped.append(number)
                    continue
                if _visually_blank(image):
                    result.blank.add(number)
                    continue
                try:
                    result.texts[number] = self._read_upright(image, limits, deadline, grid=grid)
                except OcrTimeoutError:
                    result.skipped.append(number)
                    result.slow = True
        finally:
            with ONE_AT_A_TIME:
                document.close()
        return result

    def read_image(self, data: bytes, limits: Limits, *, grid: bool = False) -> str | None:
        """A picture's text; None when it is blank. Turned upright as the
        camera recorded (EXIF), in greys, enlarged when small; a sideways
        picture is also read turned. Raises DocumentRejectedError for a
        picture that is not one of IMAGE_FORMATS or is too large."""
        import pillow_heif  # noqa: PLC0415
        import pytesseract  # noqa: PLC0415
        from PIL import Image, ImageOps  # noqa: PLC0415

        pillow_heif.register_heif_opener()  # iPhone photos (HEIC); once is enough, again is harmless

        pytesseract.pytesseract.tesseract_cmd = self.binary
        Image.MAX_IMAGE_PIXELS = limits.max_image_pixels
        try:
            opened = Image.open(io.BytesIO(data))
            kind = str(opened.format or "").upper()
            if kind not in IMAGE_FORMATS:
                raise DocumentRejectedError("Pictures can be PNG, JPG, TIFF, BMP, WEBP or HEIC.")
            width, height = opened.size
            if width * height > limits.max_image_pixels:
                raise DocumentRejectedError("The picture is too large to read.")
            opened.seek(0)  # a multi-page TIFF: its first page
            image = _on_white(ImageOps.exif_transpose(opened)).convert("L")
        except (Image.DecompressionBombError, OSError) as exc:
            raise DocumentRejectedError("The picture is damaged or too large to read.") from exc
        if image.width < MIN_OCR_WIDTH:
            scale = MIN_OCR_WIDTH / image.width
            if image.width * scale * image.height * scale <= limits.max_image_pixels:
                image = image.resize((MIN_OCR_WIDTH, round(image.height * scale)), Image.Resampling.LANCZOS)
        if _visually_blank(image):
            return None
        deadline = time.monotonic() + limits.ocr_total_deadline_seconds
        try:
            return self._read_upright(image, limits, deadline, grid=grid)
        except OcrTimeoutError as exc:
            raise DocumentRejectedError(TOOK_TOO_LONG) from exc

    def _read_upright(self, image: Any, limits: Limits, deadline: float, *, grid: bool = False) -> str:
        def read(img: Any) -> str:
            return self._text(img, limits)

        best, upright = read(image), image
        best_score = word_score(best)
        if best_score >= ROTATION_RETRY_BELOW:
            return self._with_tables(image, best, limits) if grid else best
        for angle in (90, 180, 270):
            if time.monotonic() > deadline:
                break
            turned = image.rotate(angle, expand=True, fillcolor=255)
            try:
                text = read(turned)
            except OcrTimeoutError:
                break
            score = word_score(text)
            if score >= max(ROTATION_RETRY_BELOW, best_score * 2):
                best, best_score, upright = text, score, turned
        return self._with_tables(upright, best, limits) if grid else best  # a small table has few words

    def _text(self, image: Any, limits: Limits, config: str = "") -> str:
        import pytesseract  # noqa: PLC0415

        try:
            return str(
                pytesseract.image_to_string(
                    image, lang=self.languages, config=config, timeout=limits.ocr_page_timeout_seconds
                )
            )
        except pytesseract.TesseractError:
            raise
        except RuntimeError as exc:  # pytesseract's own way to say its time is up
            raise OcrTimeoutError from exc

    def _words(self, image: Any, limits: Limits) -> list[ReadWord]:
        """Each word wherever it stands (Tesseract's sparse mode), with its confidence and place."""
        import pytesseract  # noqa: PLC0415

        try:
            d = pytesseract.image_to_data(
                image,
                lang=self.languages,
                config=APART,
                timeout=limits.ocr_page_timeout_seconds,
                output_type=pytesseract.Output.DICT,
            )
        except pytesseract.TesseractError:
            raise
        except RuntimeError as exc:
            raise OcrTimeoutError from exc
        return [
            (str(text), float(conf), (left, top, left + width, top + height))
            for text, conf, left, top, width, height in zip(
                d["text"], d["conf"], d["left"], d["top"], d["width"], d["height"], strict=True
            )
            if str(text).strip()
        ]

    def _with_tables(self, image: Any, plain: str, limits: Limits) -> str:
        """The page with its ruled tables read cell by cell, when that loses nothing the plain reading
        has (a picture whose lines are no table's keeps its plain reading); one with no lines drawn, row by
        row when its plain reading took its columns apart, and scattered words wherever they stand."""
        try:
            read = read_tables(image, lambda i: self._text(i, limits), lambda i: self._words(i, limits))
            if read is not None and _keeps(plain, read):
                return read
            if by_column(plain):
                rows = cells_apart(self._text(_enlarged(image), limits, ROWS))
                if _keeps(plain, rows) and not by_column(rows):
                    return rows
            if in_pieces(plain):
                apart = without_scraps(self._text(image, limits, APART))
                if len(words(apart)) >= len(words(plain)) * KEPT:
                    return apart
        except OcrTimeoutError:
            pass
        return plain


# A page reading as fewer real-looking words than this is retried rotated.
ROTATION_RETRY_BELOW = 8
_WORD = re.compile(r"^[A-Za-z][a-z]{2,}[,.:;]?$")


def word_score(text: str) -> int:
    """How many tokens look like real words; OCR of a sideways page scores near zero."""
    return sum(1 for token in text.split() if _WORD.match(token))


def _said(text: str) -> set[str]:
    """The real-looking words of a text, small."""
    return {token.lower().rstrip(",.:;") for token in text.split() if _WORD.match(token)}


def _enlarged(image: Any) -> Any:
    """A table's page, larger: its small figures are misread otherwise ("$0.00" for 60.00)."""
    from PIL import Image  # noqa: PLC0415

    size = (round(image.width * LARGER), round(image.height * LARGER))
    return image.resize(size, Image.Resampling.LANCZOS)


def _keeps(plain: str, read: str) -> bool:
    """Whether another reading of a page has the words of the plain one. The words themselves, not how
    many: an infographic read as a table gives as many others."""
    said, again = _said(plain), _said(read)
    return bool(again) and len(said & again) >= len(said) * KEPT


def _render(document: Any, number: int, limits: Limits) -> Any | None:
    with ONE_AT_A_TIME:
        page = document[number - 1]
        try:
            width, height = page.get_size()
            scale = limits.ocr_dpi / 72
            if width * scale * height * scale > limits.max_image_pixels:
                return None
            return page.render(scale=scale).to_pil().convert("L")
        finally:
            page.close()


def render_page(data: bytes, number: int, limits: Limits) -> Any | None:
    """One page of a PDF as a picture in greys; None when it is too large."""
    import pypdfium2  # noqa: PLC0415

    with ONE_AT_A_TIME:
        document = pypdfium2.PdfDocument(data)
    try:
        return _render(document, number, limits)
    finally:
        with ONE_AT_A_TIME:
            document.close()


def _visually_blank(image: Any) -> bool:
    low, _ = image.getextrema()
    return bool(low >= 245)
