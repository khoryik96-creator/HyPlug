"""cv.render_studio: a CV edited on the page laid out again by CV Studio's
renderer (no AI), refused with where it is wrong, and a blind one never sent
while it still shows the candidate. CV Studio's synthetic example only."""

from __future__ import annotations

import base64
import copy
import io
import json
import re
import zipfile
from pathlib import Path
from typing import Any

import pytest

from hiringplug_ai import cvstudio_edit
from hiringplug_ai.contracts import CvRenderStudioJob, CvStudioRenderedJob, JobKind
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, render_studio

EXAMPLES = Path(__file__).resolve().parents[1] / "cvstudio" / "examples"
CV: dict[str, Any] = json.loads((EXAMPLES / "normalized-result.json").read_text(encoding="utf-8"))["data"]
ID = "scv_01jbz6w0m0k8q9x2r3s4t5v6w7"
SAVED_AT = "2026-11-30T12:00:00.123456Z"


def deps() -> Deps:
    def no_download(_u: str, _m: int) -> bytes:
        raise AssertionError("laying out an edit downloads nothing")

    return Deps(download=no_download, ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, ai=None)


def laid_out(
    cv: object,
    identity: dict[str, str] | None = None,
    levels: list[dict[str, Any]] | None = None,
    reach: dict[str, str] | None = None,
    earlier: bool = False,
) -> CvStudioRenderedJob:
    payload = CvRenderStudioJob.model_validate(
        {
            "studioCvId": ID,
            "version": 3,
            "savedAt": SAVED_AT,
            "cv": cv,
            "bulletLevels": levels or [],
            "alignment": "left",
            "identity": identity,
            "reach": reach,
            **({"earlier": True} if earlier else {}),
        }
    )
    [follow_up] = render_studio.run(payload, deps())
    assert (follow_up.queue, follow_up.kind) == ("core", JobKind.cv_studio_rendered)
    assert isinstance(follow_up.payload, CvStudioRenderedJob)
    assert follow_up.payload.version == 3, "the answer names the version it was made from"
    assert follow_up.payload.savedAt.isoformat().startswith("2026-11-30T12:00:00.123456"), (
        "and the save it answers"
    )
    return follow_up.payload


def word_text(b64: str) -> str:
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(b64))) as z:
        return z.read("word/document.xml").decode()


def edited(**changes: Any) -> dict[str, Any]:
    cv = copy.deepcopy(CV)
    cv.update(changes)
    return cv


def test_an_edited_cv_is_laid_out_again_by_cv_studio() -> None:
    cv = edited(
        summary_bullets=["Led **cloud operations** for 3 data centres.", "Cut recovery time by half."]
    )
    cv["work_experiences"][0]["roles"][0]["bullets"][0] = "Ran hybrid cloud for 40 teams."
    result = laid_out(cv)
    assert result.error is None
    assert result.docxBase64 is not None
    text = word_text(result.docxBase64)
    for words in (
        "cloud operations",
        "Cut recovery time by half.",
        "Ran hybrid cloud for 40 teams.",
        "Example Cloud Sdn Bhd",
    ):
        assert words in text
    assert "Managed hybrid cloud infrastructure." not in text, "the edit replaces what it said"


def test_a_nested_bullet_keeps_its_depth() -> None:
    cv = edited()
    cv["work_experiences"][0]["roles"][0]["bullets"] = ["Ran the platform.", "Sub point under it."]
    flat = laid_out(cv)
    nested = laid_out(cv, levels=[{"text": "sub point under it.", "level": 1}])
    assert flat.docxBase64 is not None
    assert nested.docxBase64 is not None
    assert word_text(nested.docxBase64) != word_text(flat.docxBase64), "the level changes how it is laid out"


@pytest.mark.parametrize(
    ("change", "said"),
    [
        ({"work_experiences": None}, "Work experiences must be a list"),
        ({"candidate": "Avery"}, "the header must be an entry"),
        ({"summary_bullets": ["fine", 7]}, "About Him / Her, bullet 2 must be text"),
        ({"certifications": ["x" * 20_001]}, "Certification 1 is too long"),
        ({"skills": [{"category": "Tools", "items": ["Linux", {"x": 1}]}]}, "Skills 1 must be text"),
    ],
)
def test_an_edit_that_cannot_be_laid_out_says_where(change: dict[str, Any], said: str) -> None:
    assert cvstudio_edit.problem(edited(**change)) == said
    result = laid_out(edited(**change))
    assert result.docxBase64 is None
    assert result.error == said


def test_bullets_nested_too_deep_or_too_many_words_are_refused() -> None:
    deep: Any = "words"
    for _ in range(5):
        deep = {"heading": "Project", "bullets": [deep]}
    cv = edited()
    cv["work_experiences"][0]["roles"][0]["bullets"] = [deep]
    assert cvstudio_edit.problem(cv) is not None
    assert "nested too deep" in str(cvstudio_edit.problem(cv))
    many = edited(certifications=["y" * 19_000] * 20)
    assert cvstudio_edit.problem(many) == "the CV is too long"
    assert cvstudio_edit.problem(CV) is None, "CV Studio's own example is fine"


def test_a_blind_edit_still_showing_the_candidate_is_not_sent() -> None:
    avery = {
        "name": "Avery Lim",
        "email": "avery.lim@example.invalid",
        "phone": "+60 10 000 0000",
        "linkedin": "",
    }
    named = edited()
    named["summary_bullets"] = ["Avery Lim led cloud operations."]
    named["candidate"] = {**named["candidate"], "name": "Candidate C-4F2K9Q", "email": "", "phone": ""}
    result = laid_out(named, identity=avery)
    assert result.docxBase64 is None
    assert result.error is not None
    assert "name" in result.error

    blind = copy.deepcopy(named)
    blind["summary_bullets"] = ["The candidate led cloud operations."]
    assert laid_out(blind, identity=avery).docxBase64 is not None


def test_an_identity_with_nothing_in_it_looks_for_nothing() -> None:
    blank = {"name": " ", "email": "", "phone": "", "linkedin": ""}
    assert laid_out(edited(), identity=blank).docxBase64 is not None


def _about_box(document: str) -> tuple[str, str]:
    """The About Him / Her box's drawing (DrawingML) and its older VML copy."""
    marker = document.index("ABOUT HIM / HER")
    start = document.rfind("<mc:AlternateContent", 0, marker)
    fallback = document.index("<mc:Fallback>", start)
    return document[start:fallback], document[fallback : document.index("</mc:AlternateContent>", fallback)]


def _shown(xml: str) -> str:
    return "".join(re.findall(r"<w:t(?:\s[^>]*)?>([^<]*)</w:t>", xml)).strip()


@pytest.mark.parametrize(
    "points", [2, 14, 0], ids=["fitted to the summary", "at its full height", "no summary"]
)
def test_the_about_box_has_no_empty_text_box_for_a_click_to_land_in(points: int) -> None:
    """Two invisible, empty text boxes covered the About Him / Her box: a click
    beside the summary's words put the cursor in one of them (in the Word
    editor), and what was typed went there, in the middle of the box."""
    bullets = [
        f"Point {n} about the candidate's cloud work, written out at some length." for n in range(points)
    ]
    result = laid_out(edited(summary_bullets=bullets))
    assert result.docxBase64 is not None
    drawing, vml = _about_box(word_text(result.docxBase64))
    boxes = re.findall(r"<wps:wsp>.*?</wps:wsp>", drawing, re.S)
    assert [_shown(b) for b in boxes if "<wps:txbx>" in b and not _shown(b)] == [], (
        "every text box holds text"
    )
    shown = [_shown(b) for b in boxes]
    assert any("ABOUT HIM / HER" in s for s in shown), "its title kept"
    assert not points or any("Point 1 about" in s for s in shown), "its summary kept"
    assert "<pic:pic" not in drawing, "a plain box: its picture is gone (1.227.0)"
    assert '<a:srgbClr val="EAEAFE"/>' in drawing, "its light purple kept"
    old = re.findall(r"<v:(?:shape|rect)\s.*?</v:(?:shape|rect)>", vml, re.S)
    assert [o[:60] for o in old if "<v:textbox" in o and not _shown(o)] == [], (
        "nor in Word's older copy of it"
    )


def test_a_long_name_shows_whole_in_the_header() -> None:
    """ "Mohamad Noor Adam Bin Mohd Nasir" was cut to its first words: the
    header's row had a fixed height. Now it grows, and a long name is set
    smaller (HyPlug 1.129.0); a short one keeps its size."""
    long_name = "Mohamad Noor Azman Bin Mohd Nasiruddin"
    cv = edited(candidate={**CV["candidate"], "name": long_name})
    result = laid_out(cv)
    assert result.docxBase64 is not None
    xml = word_text(result.docxBase64)
    row = xml[: xml.index(long_name)].rsplit("<w:tr>", 1)[1]
    assert 'w:hRule="atLeast"' in row, "the row grows with the name"
    assert 'w:hRule="exact"' not in row
    size = re.findall(r'<w:sz w:val="(\d+)"/>', xml[xml.index(long_name) - 400 : xml.index(long_name)])
    assert size[-1] == "32", "a long name is set smaller"
    short = word_text(laid_out(edited(candidate={**CV["candidate"], "name": "Aina Tan"})).docxBase64 or "")
    assert (
        re.findall(r'<w:sz w:val="(\d+)"/>', short[short.index("Aina Tan") - 400 : short.index("Aina Tan")])[
            -1
        ]
        == "44"
    )


def test_contact_details_taken_out_of_the_file_go_from_what_is_kept_too() -> None:
    """A CV made before 1.254.5, its line of contact details read as the
    first job: the answer names what the file says, so the page shows it too."""
    cv = edited()
    assert laid_out(cv).cv is None, "nothing taken out: the edit itself is kept"
    amount = copy.deepcopy(cv)
    amount["candidate"]["phone"] = "50 000 000"  # taken for a phone before 1.254.5, and printed nowhere
    assert laid_out(amount, reach={"name": "Dana Lim", "email": "", "phone": "", "linkedin": ""}).cv is None
    cv["candidate"]["current_company"] = "dana.lim@example.com"
    cv["work_experiences"].insert(
        0,
        {
            "date_range": "+60 12 to 345 6789",
            "company": "dana.lim@example.com",
            "roles": [{"title": "Malaysia | LinkedIn: linkedin.com/in/dana-lim-", "bullets": []}],
        },
    )
    done = laid_out(cv)
    assert done.error is None
    assert done.docxBase64 is not None
    assert done.cv is not None
    assert done.cv["work_experiences"] == edited()["work_experiences"]
    for shown in ("345 6789", "dana.lim"):
        assert shown not in word_text(done.docxBase64)
        assert shown not in json.dumps(done.cv)


def test_a_cv_made_earlier_keeps_a_number_that_may_be_no_phone() -> None:
    """HyPlug cleans it by itself: the rest goes, and it is saved. In a person's edit it goes too."""
    dana = {"name": "Dana Lim", "email": "dana.lim@example.com", "phone": "", "linkedin": ""}
    cv = edited(summary_bullets=["Site supervisor of 2019.", "Reach her: +60 12-345 6789"])
    cv["certifications"] = ["Forklift training of 2019, 0120190199"]
    cleaned = laid_out(cv, reach=dana, earlier=True)
    assert cleaned.error is None
    assert cleaned.docxBase64 is not None
    assert cleaned.cv is not None
    assert cleaned.cv["certifications"] == cv["certifications"]
    text = word_text(cleaned.docxBase64)
    assert "0120190199" in text
    assert "345 6789" not in text
    by_a_person = laid_out(cv, reach=dana)
    assert by_a_person.cv is not None
    assert by_a_person.cv["certifications"] == ["Forklift training of 2019"]


def test_a_cv_with_no_job_left_is_laid_out_without_one() -> None:
    dana = {"name": "Dana Lim", "email": "dana.lim@example.com", "phone": "", "linkedin": ""}
    cv = edited()
    cv["work_experiences"] = [
        {"date_range": "+60 12 to 345 6789", "company": "dana.lim@example.com", "roles": []},
    ]
    cleaned = laid_out(cv, reach=dana, earlier=True)
    assert cleaned.docxBase64 is not None
    assert cleaned.cv is not None
    assert cleaned.cv["work_experiences"] == [], "which tells HyPlug that it has to be formatted again"
