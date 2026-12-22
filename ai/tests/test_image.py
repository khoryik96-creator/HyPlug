"""Pictures of a CV are read with OCR (Tesseract), as CV Studio does."""

from __future__ import annotations

import io

import pillow_heif
import pypdfium2
import pytesseract
import pytest
from PIL import Image

from hiringplug_ai.extraction import TesseractOcr, extract
from hiringplug_ai.extraction.ocr import TOOK_TOO_LONG
from hiringplug_ai.extraction.sniff import sniff

from .documents import scanned_pdf, text_pdf

CV = [
    "Siti Aisyah binti Rahman",
    "Senior Auditor at Contoh Audit",
    "Statutory audit of listed groups",
    "SAP FICO and MFRS reporting",
]


def picture(fmt: str, scale: float = 1.0, rotate: int = 0, exif_turn: bool = False) -> bytes:
    page = pypdfium2.PdfDocument(text_pdf(CV, font_size=14))[0]
    image = page.render(scale=scale * 150 / 72).to_pil().convert("RGB").rotate(rotate, expand=True)
    out = io.BytesIO()
    if fmt == "HEIF":  # an iPhone photo sent as a file (1.118.0)
        pillow_heif.from_pillow(image).save(out, quality=90)
        return out.getvalue()
    if exif_turn:  # a phone photo stored sideways, with "turn me" in its EXIF
        exif = Image.Exif()
        exif[0x0112] = 6  # rotate 90 clockwise to display
        image.rotate(90, expand=True).save(out, format=fmt, exif=exif)
    else:
        image.save(out, format=fmt)
    return out.getvalue()


def test_pictures_are_told_by_their_bytes() -> None:
    for fmt in ("PNG", "JPEG", "TIFF", "BMP", "WEBP", "HEIF"):
        assert sniff(picture(fmt, scale=0.2)) == "image", fmt


@pytest.mark.ocr
def test_a_picture_of_a_cv_is_read() -> None:
    for fmt in ("PNG", "JPEG", "WEBP", "HEIF"):
        result = extract(picture(fmt), ocr=TesseractOcr())
        assert result.status == "extracted", (fmt, result.error)
        assert "Siti Aisyah" in (result.text or ""), fmt
        assert "MFRS" in (result.text or ""), fmt
        assert result.extractor.startswith("tesseract")


@pytest.mark.ocr
def test_a_small_screenshot_is_enlarged_and_a_phone_photo_turned_upright() -> None:
    small = extract(picture("PNG", scale=0.45), ocr=TesseractOcr())
    assert "Statutory audit" in (small.text or ""), small.text
    turned = extract(picture("JPEG", exif_turn=True), ocr=TesseractOcr())
    assert "Senior Auditor" in (turned.text or ""), turned.text


def test_a_picture_without_ocr_waits_for_it_and_a_damaged_one_says_so() -> None:
    assert extract(picture("PNG", scale=0.2), ocr=None).status == "needs_ocr"
    broken = extract(b"\x89PNG\r\n\x1a\n" + b"\x00" * 50, ocr=TesseractOcr())
    assert broken.status == "failed"
    blank = io.BytesIO()
    Image.new("RGB", (800, 1000), "white").save(blank, format="PNG")
    assert extract(blank.getvalue(), ocr=TesseractOcr()).status == "failed"


def test_a_text_starting_with_bm_is_not_a_picture() -> None:
    assert sniff(b"BMW Group Malaysia, Data Engineer since 2019, Kuala Lumpur") != "image"


def test_an_mp4_or_other_iso_file_is_not_taken_for_a_heic_picture() -> None:
    assert sniff(b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2") == "unknown"


@pytest.mark.ocr
def test_a_picture_with_a_see_through_background_is_read() -> None:
    # Cut out of a web page, its background was see-through black: read as black on black (1.254.1).
    seen = Image.open(io.BytesIO(picture("PNG"))).convert("L")
    clear = Image.new("RGBA", seen.size, (0, 0, 0, 0))
    clear.putalpha(seen.point(lambda v: 255 - v))
    out = io.BytesIO()
    clear.save(out, format="PNG")
    assert "Statutory audit" in (extract(out.getvalue(), ocr=TesseractOcr()).text or "")


def test_a_page_the_server_had_no_time_for_is_said_and_the_others_kept(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Tesseract's timeout reached the recruiter as "the file may be damaged", with every page lost.
    said = iter(["Annual leave of sixteen days for all the staff of the office", None])

    def read(*_: object, **__: object) -> str:
        words = next(said, None)
        if words is None:
            raise RuntimeError("Tesseract process timeout")
        return words

    monkeypatch.setattr(pytesseract, "image_to_string", read)
    two = extract(scanned_pdf(text_pdf(CV, CV)), ocr=TesseractOcr())
    assert two.status == "extracted"
    assert "sixteen days" in (two.text or "")
    assert any("page" in w for w in two.warnings), two.warnings
    one = extract(picture("PNG"), ocr=TesseractOcr())
    assert (one.status, one.error) == ("failed", TOOK_TOO_LONG)
