"""A formatted CV whose Core Expertise came out in pieces (every point cut at
its commas), its own profile repeated under Skills, its current job without
"to Present" ("09 Jun 2022 - Continue"), and a Word file LibreOffice could not
open (it ended on the paragraph pinned to the page's foot). All text is
invented."""

from __future__ import annotations

import io
import re
import tempfile
import zipfile
from pathlib import Path
from typing import Any

from hiringplug_ai import cvstudio, office

POINTS = [
    "Oracle and PostgreSQL administration, replication, partitioning ; some exposure to MongoDB",
    "Installation, migration, upgrades, patching, backup/recovery, reorganization and troubleshooting.",
    "User, role and permission management.",
]
SOURCE = (
    "ARJUN EXAMPLE\nCORE EXPERTISE\n"
    + "\n".join(POINTS)
    + "\nPROFESSIONAL EXPERIENCE\nContoh Tech 09 Jun 2022 - Continue\n"
)


def cv(**over: Any) -> dict[str, Any]:
    data: dict[str, Any] = {
        "candidate": {"name": "Arjun Example", "position": "Database Lead", "company": "Contoh Tech"},
        "summary_bullets": ["Brings 15+ years of database administration across Oracle and PostgreSQL."],
        "work_experiences": [
            {
                "company": "Contoh Tech",
                "date_range": "09 Jun 2022 - Continue",
                "roles": [
                    {
                        "title": "Database Lead",
                        "date_range": "09 Jun 2022 - Continue",
                        "bullets": ["Leads the database team."],
                    }
                ],
            }
        ],
        "education": [],
        "certifications": [],
        "skills": [
            {
                "category": "Summary",
                "items": "Database professional with 15+ years across Oracle and PostgreSQL.",
            },
            {"category": "Core Expertise", "items": "\n".join(POINTS)},
            {"category": "Databases", "items": "Oracle 19c; PostgreSQL 15"},
        ],
    }
    data.update(over)
    return data


def checked(data: dict[str, Any]) -> dict[str, Any]:
    out = cvstudio.after_parse(data, SOURCE, correct_language=False)["data"]
    assert isinstance(out, dict)
    return out


def body_xml(docx: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(docx)) as z:
        return z.read("word/document.xml").decode()


def test_core_expertise_keeps_each_point_whole() -> None:
    skills = {s["category"]: s["items"] for s in checked(cv())["skills"]}
    assert skills["Core Expertise"] == POINTS, "a point is never cut at its commas"


def test_a_one_line_list_of_short_values_is_still_split() -> None:
    data = cv(skills=[{"category": "Core Expertise", "items": "Oracle, PostgreSQL, MongoDB, Redis"}])
    assert checked(data)["skills"][0]["items"] == ["Oracle", "PostgreSQL", "MongoDB", "Redis"]


def test_continue_is_present() -> None:
    job = checked(cv())["work_experiences"][0]
    assert job["date_range"] == "Jun 2022 to Present"


def test_the_profile_is_not_said_again_under_skills_and_libreoffice_opens_the_file() -> None:
    data = checked(cv())
    docx = cvstudio.render(data, alignment="left", bullet_levels=[])
    text = cvstudio.word_text(docx)
    assert "Database professional with 15+ years" not in text, "the summary is on the first page already"
    assert "Installation, migration, upgrades, patching" in text
    body = body_xml(docx)
    last = re.findall(r"<w:p[ >].*?</w:p>|<w:p/>", body[: body.rindex("<w:sectPr")], re.S)[-1]
    assert "w:framePr" not in last, "the document never ends on a pinned paragraph"
    assert office.available(), "LibreOffice is needed for this test (see AGENTS.md)"
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "cv.docx"
        path.write_bytes(docx)
        assert office.convert(path, Path(tmp), "pdf"), "LibreOffice opens it"


def test_without_a_written_summary_the_profile_stays_under_skills() -> None:
    data = checked(cv(summary_bullets=[]))
    data["summary_bullets"] = []
    docx = cvstudio.render(data, alignment="left", bullet_levels=[])
    assert "Database professional with 15+ years" in cvstudio.word_text(docx), "never lost"
