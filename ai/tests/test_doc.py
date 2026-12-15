"""Old Word (.doc) files: antiword, and LibreOffice when antiword cannot read the file.

The fixture was made from invented text (Word -> "Word 97" in LibreOffice).
"""

from __future__ import annotations

import shutil
import time
from pathlib import Path

import pytest

from hiringplug_ai import office
from hiringplug_ai.extraction import doc_reader, extract
from hiringplug_ai.parsing import parse_cv

DOC = (Path(__file__).parent / "fixtures" / "old-word.doc").read_bytes()


def test_old_word_files_are_read_with_antiword() -> None:
    result = extract(DOC, ocr=None)
    assert result.status == "extracted", result.error
    assert result.extractor.startswith("antiword")
    assert result.text
    assert "Ahmad Rizal bin Hassan" in result.text
    assert "[pic]" not in result.text


def test_libreoffice_reads_what_antiword_cannot(monkeypatch: pytest.MonkeyPatch) -> None:
    real_which = shutil.which
    monkeypatch.setattr(shutil, "which", lambda name: None if name == "antiword" else real_which(name))
    result = extract(DOC, ocr=None)
    assert result.status == "extracted", result.error
    assert result.extractor.startswith("libreoffice+python-docx")
    assert result.text
    assert "Network Engineer | Contoh Teknologi Sdn Bhd" in result.text


def test_other_office_files_are_refused_with_advice(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(shutil, "which", lambda name: None)  # neither tool can read it
    result = extract(DOC, ocr=None)
    assert result.status == "failed"
    assert result.error
    assert "save it as .docx or PDF" in result.error


def test_a_hung_libreoffice_is_stopped_with_its_children(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    # A stand-in "soffice" that starts a child (like soffice.bin) and hangs.
    fake = tmp_path / "soffice"
    marker = tmp_path / "child.pid"
    fake.write_text(f"#!/bin/sh\nsleep 300 &\necho $! > {marker}\nwait\n")
    fake.chmod(0o755)
    monkeypatch.setattr(office, "TIMEOUT_SECONDS", 1)
    monkeypatch.setattr(shutil, "which", lambda name: str(fake) if name == "soffice" else None)
    result = extract(DOC, ocr=None)
    assert result.status == "failed"
    stat = Path(f"/proc/{int(marker.read_text())}/stat")
    time.sleep(0.2)
    # The child was stopped too: gone, or a zombie waiting to be reaped.
    assert not stat.exists() or stat.read_text().split(") ", 1)[1].startswith("Z")


def test_a_name_and_email_in_the_page_header_are_read() -> None:
    # antiword leaves out a page's header (and text boxes), where many CVs put
    # their name and contacts: with no email in its text, LibreOffice reads it.
    doc = (Path(__file__).parent / "fixtures" / "old-word-header.doc").read_bytes()
    result = extract(doc, ocr=None)
    assert result.status == "extracted", result.error
    assert result.extractor.startswith("libreoffice+")
    assert result.text
    assert "Kavitha Ramasamy PMP" in result.text
    assert "kavitha.r@example.com" in result.text
    assert "Professional Summary" in result.text


def test_what_antiword_prints_of_a_header_comes_first_where_the_name_is_looked_for(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # A CV's name, address and contacts in its page header: antiword prints them
    # last, after a line of dashes, and the name was read from the file name
    # ("Example Resume") instead (1.199.1). Invented person.

    body = (
        "PROFESSIONAL SUMMARY\n\nFinance systems consultant with eight years of SAP FICO support.\n\n"
        "PROFESSIONAL EXPERIENCE\n\nFICO Functional Lead | Contoh Teknologi Sdn Bhd | Jan 2021 - Present\n\n"
    )
    header = (
        "WILLOW TAN MEI LING\nNO: 12 JALAN CONTOH 50450 KUALA LUMPUR\n"
        "Mobile: 012-3456789\nEmail: willow.tan@example.com\n"
    )
    monkeypatch.setattr(doc_reader, "_antiword", lambda _path: f"{body}\n{'-' * 23}\n{header}\n\n")
    result = extract(DOC, ocr=None)
    assert result.text
    assert result.text.startswith("WILLOW TAN MEI LING")
    assert "-----" not in result.text
    profile = parse_cv(result.text, "Willow_Tan_Resume_1.doc")
    assert profile.fullName
    assert profile.fullName.value == "Willow Tan Mei Ling"
    assert profile.location
    assert profile.location.value == "Kuala Lumpur, Malaysia"


def test_a_long_block_after_dashes_is_the_cv_itself_and_stays_where_it_is() -> None:
    long_tail = "\n".join(f"Line {n}" for n in range(20))
    text = f"Top\n-----------------------\n{long_tail}\n"
    assert doc_reader.aside_first(text) == text
    assert doc_reader.aside_first("No dashes here\n") == "No dashes here\n"
    header = "Name\nname@example.com"
    assert doc_reader.aside_first(f"Body\n-----------------------\n{header}\n") == f"{header}\n\nBody\n"


def test_a_short_block_after_dashes_without_an_email_or_phone_is_not_taken_for_a_header() -> None:
    # A footnote or a footer: put first, its line would be read as the candidate's name.
    body = "Willow Tan\nwillow@example.com\nSKILLS\n-----------------------\n"
    text = f"{body}Dr Lee Wei Ming, referee\nAvailable on request\n"
    assert doc_reader.aside_first(text) == text
    with_phone = text.replace("Available on request", "+60 12-345 6789")
    assert doc_reader.aside_first(with_phone).startswith("Dr Lee")
