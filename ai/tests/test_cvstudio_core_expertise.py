"""A formatted CV whose Core Expertise came out in pieces (every point cut at
its commas), its own profile repeated under Skills (now left out when the
About Him / Her says the same), its current job without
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

from hiringplug_ai import cvstudio, cvstudio_summary, office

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


def test_list_shapes_and_sentences() -> None:
    def items(text: str) -> list[str]:
        found = checked(cv(skills=[{"category": "Core Expertise", "items": text}]))["skills"][0]["items"]
        assert isinstance(found, list)
        return [str(item) for item in found]

    assert items("Strategic Planning, Budgeting, Team Leadership, Stakeholder Management.") == [
        "Strategic Planning",
        "Budgeting",
        "Team Leadership",
        "Stakeholder Management",
    ], "a closing full stop is not a reason to keep a list whole"
    assert items("Oracle, MySQL, PostgreSQL, etc.") == ["Oracle", "MySQL", "PostgreSQL"]
    assert items("Oracle, MySQL, PostgreSQL, etc") == ["Oracle", "MySQL", "PostgreSQL"], (
        "etc without its full stop"
    )
    assert items("Node.js, Vue.js, Express.js") == ["Node.js", "Vue.js", "Express.js"]
    assert items("Installation, migration, upgrades, etc.") == ["Installation", "migration", "upgrades"], (
        "etc. makes it a list"
    )
    point = "Installation, migration, upgrades, patching, backup/recovery, reorganization and troubleshooting"
    assert items(point) == [point], "one point running on in lower case is a sentence"


def test_the_profile_is_said_once() -> None:
    data = checked(cv())
    assert cvstudio_summary.without_repeated_profile(data) == 1
    assert [s["category"] for s in data["skills"]] == ["Core Expertise", "Databases"]


def test_a_profile_group_with_other_words_stays() -> None:
    other = {
        "category": "About Him / Her",
        "items": "Nationality: Malaysian. Driving licence: B2. Willing to relocate.",
    }
    same = {
        "category": "Professional Summary:",
        "items": "Database professional with 15+ years across Oracle and PostgreSQL.",
    }
    data = cv(skills=[other, same])
    assert cvstudio_summary.without_repeated_profile(data) == 1
    assert data["skills"] == [other]
    blank = cv(summary_bullets=["", "  "])
    assert cvstudio_summary.without_repeated_profile(blank) == 0, "no summary printed: the profile stays"


def test_the_word_file_opens_in_libreoffice_and_keeps_skills_with_its_first_group() -> None:
    data = checked(cv())
    data["work_experiences"][0]["date_range"] = "09 Jun 2022 - Continue"  # as the editor may send it
    data["work_experiences"][0]["roles"][0]["date_range"] = "09 Jun 2022 - Continue"
    docx = cvstudio.render(data, alignment="left", bullet_levels=[])
    text = cvstudio.word_text(docx)
    assert "Jun 2022 to Present" in text, "the renderer reads Continue as Present too"
    assert "Installation, migration, upgrades, patching" in text
    body = body_xml(docx)
    paragraphs = re.findall(r"<w:p[ >].*?</w:p>|<w:p/>", body[: body.rindex("<w:sectPr")], re.S)
    assert "w:framePr" not in paragraphs[-1], "the document never ends on a pinned paragraph"
    skills = next(i for i, p in enumerate(paragraphs) if re.sub(r"<[^>]+>", "", p).strip() == "Skills:")
    assert "<w:keepNext/>" in paragraphs[skills + 1], "Skills: is never alone at a page's foot"
    assert office.available(), "LibreOffice is needed for this test (see AGENTS.md)"
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "cv.docx"
        path.write_bytes(docx)
        assert office.convert(path, Path(tmp), "pdf"), "LibreOffice opens it"
