"""HyPlug's touches to CV Studio's reading (cvstudio_shape): projects listed
under a project label are drawn with their lines, and a school's single
finishing date is kept. CV Studio's synthetic example and invented text only."""

from __future__ import annotations

import copy
import io
import json
import zipfile
from pathlib import Path
from typing import Any

from hiringplug_ai import cvstudio, cvstudio_shape

EXAMPLES = Path(__file__).resolve().parents[1] / "cvstudio" / "examples"
CV: dict[str, Any] = json.loads((EXAMPLES / "normalized-result.json").read_text(encoding="utf-8"))["data"]

# A project label holding named projects, each with its own paragraph, as the
# AI gives it back: groups inside a group.
PROJECTS: dict[str, Any] = {
    "heading": "Project / Assignment",
    "bullets": [
        {
            "heading": "Ledger Migration for Example Bank",
            "bullets": ["Moved twelve entities onto one ledger in nine months."],
        },
        {
            "heading": "Group Reporting Rollout",
            "bullets": [
                {"heading": "Phase 1: Malaysia", "bullets": ["Set up month-end close for four entities."]},
                "Trained twenty finance users.",
            ],
        },
    ],
}


def with_projects() -> dict[str, Any]:
    cv = copy.deepcopy(CV)
    cv["work_experiences"][0]["roles"][0]["bullets"] = [
        "Led the finance systems team.",
        PROJECTS,
        "Reported to the CFO.",
    ]
    return cv


def word_text(docx: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(docx)) as z:
        return z.read("word/document.xml").decode()


def test_projects_under_a_project_label_are_drawn_with_their_lines() -> None:
    text = word_text(cvstudio.render(with_projects(), alignment="left", bullet_levels=[]))
    for words in (
        "Project / Assignment",
        "Ledger Migration for Example Bank",
        "Moved twelve entities onto one ledger in nine months.",
        "Group Reporting Rollout",
        "Phase 1: Malaysia",
        "Set up month-end close for four entities.",
        "Trained twenty finance users.",
        "Reported to the CFO.",
    ):
        assert words in text, words
    order = [
        text.index(w)
        for w in (
            "Project / Assignment",
            "Ledger Migration",
            "Moved twelve",
            "Group Reporting",
            "Phase 1",
            "Set up month-end",
            "Trained twenty",
            "Reported to the CFO",
        )
    ]
    assert order == sorted(order), "in the CV's own order"


def test_groups_inside_groups_become_groups_one_after_another() -> None:
    cv = with_projects()
    flat = cvstudio_shape.flat_groups(cv)
    assert flat["work_experiences"][0]["roles"][0]["bullets"] == [
        "Led the finance systems team.",
        {"heading": "Project / Assignment", "bullets": []},
        {
            "heading": "Ledger Migration for Example Bank",
            "bullets": ["Moved twelve entities onto one ledger in nine months."],
        },
        {"heading": "Group Reporting Rollout", "bullets": []},
        # A line after an inner group stays after it, as it was drawn.
        {
            "heading": "Phase 1: Malaysia",
            "bullets": ["Set up month-end close for four entities.", "Trained twenty finance users."],
        },
        "Reported to the CFO.",
    ]
    assert cv == with_projects(), "the CV given is not changed"
    assert cvstudio_shape.flat_groups(flat) == flat, "a flat CV stays as it is"
    assert cvstudio_shape.flat_groups(CV) == CV, "CV Studio's own example has nothing to lift"


def school(date_range: str = "") -> dict[str, Any]:
    return {
        "date_range": date_range,
        "institution": "Universiti Contoh",
        "degree": "Bachelor of Accounting (Hons)",
    }


def test_a_school_finished_on_one_date_keeps_it() -> None:
    source = "EDUCATION\nBachelor of Accounting (Hons)\nUniversiti Contoh\nCompleted: MARCH 2019\nCGPA 3.5\n"
    cv = cvstudio_shape.education_dates({"education": [school()]}, source)
    assert cv["education"][0]["date_range"] == "March 2019"
    graduated = "Universiti Contoh - Bachelor of Accounting (Hons), graduated in 2018"
    assert (
        cvstudio_shape.education_dates({"education": [school()]}, graduated)["education"][0]["date_range"]
        == "2018"
    )


def test_a_school_date_is_never_guessed() -> None:
    # A date that does not say the school was finished, or one far below it, is not taken.
    for source in (
        "Bachelor of Accounting (Hons)\nUniversiti Contoh\n2015 - 2019 intake list\n",
        "Bachelor of Accounting (Hons)\nUniversiti Contoh\n\n\n\n\nCompleted: March 2019 (an ACCA paper)\n",
    ):
        assert (
            cvstudio_shape.education_dates({"education": [school()]}, source)["education"][0]["date_range"]
            == ""
        )
    # Dates read already stay as they are.
    kept = cvstudio_shape.education_dates(
        {"education": [school("2015 to 2019")]}, "Bachelor of Accounting (Hons)\nCompleted: 2020"
    )
    assert kept["education"][0]["date_range"] == "2015 to 2019"


def test_a_date_under_another_school_or_a_short_name_is_not_taken() -> None:
    diploma = {"date_range": "", "institution": "Kolej Contoh", "degree": "Diploma in Business"}
    # The date sits under the next school: it is that school's, not the diploma's.
    source = (
        "Diploma in Business\nKolej Contoh\n"
        "Bachelor of Accounting (Hons)\nUniversiti Contoh\nCompleted: March 2019\n"
    )
    cv = cvstudio_shape.education_dates({"education": [diploma, school()]}, source)
    assert [s["date_range"] for s in cv["education"]] == ["", "March 2019"]
    # "BA" is in "Bank": a name this short is not looked for.
    short = {"date_range": "", "institution": "", "degree": "BA"}
    cv = cvstudio_shape.education_dates({"education": [short]}, "Bank Negara internship\nCompleted: 2017\n")
    assert cv["education"][0]["date_range"] == ""


def test_a_school_named_short_keeps_its_date() -> None:
    # Malaysian CVs often name both by their letters ("MBA, UTM"): whole words, so still found.
    short = {"date_range": "", "institution": "UTM", "degree": "MBA"}
    cv = cvstudio_shape.education_dates({"education": [short]}, "MBA, UTM\nCompleted: 2019\n")
    assert cv["education"][0]["date_range"] == "2019"


def test_one_finishing_date_goes_to_one_school() -> None:
    diploma = {"date_range": "", "institution": "Kolej Contoh", "degree": "Diploma in Business"}
    source = "Kolej Contoh and Universiti Contoh\nGraduated 2019\n"
    cv = cvstudio_shape.education_dates({"education": [diploma, school()]}, source)
    assert sorted(s["date_range"] for s in cv["education"]) == ["", "2019"]


def test_cv_studio_rules_then_hyplugs_touches() -> None:
    parsed = json.loads((EXAMPLES / "synthetic-provider-parse.json").read_text(encoding="utf-8"))
    source = (EXAMPLES / "synthetic-source.txt").read_text(encoding="utf-8")
    roles = parsed["work_experiences"][0]["roles"]
    roles[0]["bullets"] = [*roles[0].get("bullets", []), PROJECTS]
    data = cvstudio.after_parse(parsed, source, correct_language=False)["data"]
    groups = [b for b in data["work_experiences"][0]["roles"][0]["bullets"] if isinstance(b, dict)]
    assert groups, "the projects are there"
    assert all(isinstance(line, str) for g in groups for line in g["bullets"]), (
        "no group inside a group is left"
    )
    assert any("Ledger Migration" in g["heading"] for g in groups)
