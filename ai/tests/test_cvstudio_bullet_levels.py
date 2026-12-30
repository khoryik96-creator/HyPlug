"""A formatted CV's bullets nest as the original shows them: Word's list level
number is not how deep a bullet sits when a CV sets its indent by hand, and a
numbered title stands above the points under it."""

from __future__ import annotations

import base64
import io
import json
from typing import Any

import docx
import pytest
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

from hiringplug_ai.contracts import CvStudioFormattedJob

from .test_format_studio import FakeAI, a_docx, job, run

import cvstudio_docx_extract as engine  # type: ignore[import-not-found]  # isort: skip


def _bullet(d: docx.document.Document, text: str, level: int, left_twips: int | None) -> None:
    p = d.add_paragraph(text, style="List Bullet")
    ppr = p._p.get_or_add_pPr()
    num = ppr.find(qn("w:numPr"))
    if num is None:
        num = OxmlElement("w:numPr")
        ppr.append(num)
        num_id = OxmlElement("w:numId")
        num_id.set(qn("w:val"), "1")
        num.append(num_id)
    ilvl = num.find(qn("w:ilvl"))
    if ilvl is None:
        ilvl = OxmlElement("w:ilvl")
        num.insert(0, ilvl)
    ilvl.set(qn("w:val"), str(level))
    if left_twips is not None:
        ind = OxmlElement("w:ind")
        ind.set(qn("w:left"), str(left_twips))
        ppr.append(ind)


def test_bullets_nest_by_how_deep_they_sit_not_by_their_list_level() -> None:
    d = docx.Document()
    d.add_paragraph("Achievements")
    # Level 2 and 3 of a list drawn shallow by hand, their sub-points deeper.
    _bullet(d, "Completed two end to end implementations", 2, 709)
    _bullet(d, "Contoh Telco for Accounts Payable", 0, 993)
    _bullet(d, "Contoh Berhad for Asset Accounting", 0, 993)
    _bullet(d, "Completed four rollouts of the FICO module", 2, 709)
    d.add_paragraph("Support Role")
    _bullet(d, "Support team member for SAP FICO", 3, 709)
    _bullet(d, "Create and maintain cost centres", 0, 709)
    buf = io.BytesIO()
    d.save(buf)
    levels = {e["text"]: e["level"] for e in engine._extract_docx_bullet_levels(buf.getvalue())}
    assert levels == {
        "contoh telco for accounts payable": 1,
        "contoh berhad for asset accounting": 1,
    }, "the sub-points one level in; the rest (levels 2 and 3 drawn shallow) at the first level"


@pytest.mark.parametrize(
    ("lines", "levels"),
    [
        (["1. New warehouse", "Opened it", "Staffed it", "2. Order system", "Moved it"], [0, 1, 1, 0, 1]),
        (["Led the team", "1. New warehouse", "Opened it", "2. Order system", "Moved it"], [0, 0, 1, 0, 1]),
        (["1. New warehouse", "Opened it", "Staffed it"], [0, 1, 1]),
        (["1. New warehouse", "Opened it", "1. Order system", "Moved it"], [0, 1, 0, 1]),
        (["1. New warehouse", "Opened it", "2. Order system"], [0, 1, 0]),
        (["1. Sites", "a) North", "b) South", "2. Carriers", "a) Road"], [0, 1, 1, 0, 1]),
        (["1. Sites", "a) North", "Opened it", "b) South", "Ran it", "2. Carriers"], [0, 1, 2, 1, 2, 0]),
        (
            ["\u2022 1. New warehouse", "\u2022 Opened it", "\u2022 2. Order system", "\u2022 Moved it"],
            [0, 1, 0, 1],
        ),
        # Labelled lines under a line of their own are its items, as before.
        (["Responsible for:", "1. Stock", "2. Safety", "3. Shifts", "Led the team"], [0, 1, 1, 1, 0]),
        (["Phase 1:", "1. Plan", "2. Build", "Phase 2:", "3. Move", "4. Run"], [0, 1, 1, 0, 1, 1]),
        (["In charge of:", "1. Stock", "Led the team"], [0, 1, 0]),
        # A point of a title may have items of its own.
        (
            ["1. Sites", "In charge of:", "a) North", "b) South", "2. Carriers", "In charge of:", "a) Road"],
            [0, 1, 2, 2, 0, 1, 2],
        ),
        (
            [
                "Projects:",
                "1. Sites",
                "Ran two",
                "They were:",
                "a) North",
                "Opened it",
                "b) South",
                "2. Carriers",
            ],
            [0, 0, 1, 1, 2, 3, 2, 0],
        ),
        (["1. Sites", "In charge of:", "2. Carriers"], [0, 1, 0]),
        (["1. Sites", "a) North", "Then:", "b) South", "c) East", "2. Carriers"], [0, 1, 2, 1, 1, 0]),
        # Titles, then a line with items of its own.
        (
            ["1. Sites", "Opened one", "2. Carriers", "Signed two", "Also:", "1. Stock", "2. Safety"],
            [0, 1, 0, 1, 0, 1, 1],
        ),
        # A list numbered all the way hangs below nothing.
        (["1. Stock", "2. Safety", "3. Shifts"], [0, 0, 0]),
        (["1. Stock", "2. Safety", "Led the team"], [0, 0, 0]),
        # (i) and (v) are numbers beside (ii) and (iv), letters beside (h).
        (["Duties:", "(i) a", "(ii) b", "(iii) c", "(iv) d", "(v) e", "(vi) f"], [0, 1, 1, 1, 1, 1, 1]),
        (["(g) a", "(h) b", "(i) c", "(j) d"], [0, 0, 0, 0]),
        (["Led the team", "Ran the shifts"], [0, 0]),
        ([], []),
    ],
)
def test_a_numbered_title_stands_above_its_points(lines: list[str], levels: list[int]) -> None:
    assert engine._infer_outline_levels(lines) == levels


ACHIEVEMENTS = [
    "1. New warehouse",
    "Opened the site two months ahead of plan",
    "Hired and trained a team of forty",
    "2. Order system",
    "Moved every order from paper to the new system",
]


def a_cv(*bullets: object) -> dict[str, Any]:
    role = {
        "title": "Head of Operations",
        "date_range": "",
        "reason_for_leaving": "",
        "bullets": list(bullets),
    }
    return {
        "candidate": {"name": "Dana Lim", "notice_period": "", "languages": ""},
        "summary_bullets": [],
        "work_experiences": [
            {"company": "Northwind Trading Sdn Bhd", "date_range": "Jan 2018 to Present", "roles": [role]}
        ],
        "education": [],
        "certifications": [],
        "skills": [],
    }


def formatted(cv: dict[str, Any], data: bytes | None = None) -> CvStudioFormattedJob:
    source = data or a_docx("Dana Lim\nJan 2018 to Present Northwind Trading Sdn Bhd")
    result = run(FakeAI(json.dumps(cv)), job(), source)
    assert result.error is None
    return result


def drawn(result: CvStudioFormattedJob) -> dict[str, tuple[int, int]]:
    """Each bullet of the Word file: how deep, and how far in (twips)."""
    assert result.docxBase64 is not None
    out = {}
    for p in docx.Document(io.BytesIO(base64.b64decode(result.docxBase64))).element.body.iter(qn("w:p")):
        depth = p.xpath("./w:pPr/w:numPr[w:numId/@w:val='47']/w:ilvl/@w:val")
        if depth:
            text = "".join(t.text or "" for t in p.iter(qn("w:t")))
            out[text] = (int(depth[0]), int(p.xpath("./w:pPr/w:ind/@w:left")[0]))
    return out


def test_the_word_file_shows_titles_at_the_edge_and_their_points_one_step_in() -> None:
    """The owner's case (30 Dec): under "Key achievements" the titles stood a
    step in and their points at the edge."""
    result = formatted(
        a_cv("Reporting to the Managing Director", {"heading": "Key achievements", "bullets": ACHIEVEMENTS})
    )
    assert drawn(result) == {
        "Reporting to the Managing Director": (0, 720),
        "New warehouse": (0, 720),
        "Opened the site two months ahead of plan": (1, 1440),
        "Hired and trained a team of forty": (1, 1440),
        "Order system": (0, 720),
        "Moved every order from paper to the new system": (1, 1440),
    }
    assert {level.text for level in result.bulletLevels or []} == {
        "opened the site two months ahead of plan",
        "hired and trained a team of forty",
        "moved every order from paper to the new system",
    }, "kept with the CV, so the page editor shows the same"


def test_a_list_under_a_heading_does_not_hang_below_the_lines_before_it() -> None:
    result = formatted(a_cv("Led the team", {"heading": "Duties", "bullets": ["1. Stock", "2. Safety"]}))
    assert {depth for depth, _ in drawn(result).values()} == {0}
    # Each list is read by itself; a section's name alone becomes a heading too.
    single = ["1. New warehouse", "Opened the site", "Hired a team"]
    for bullets in (
        ["In charge of:", {"heading": "Projects", "bullets": single}],
        ["In charge of the depot", "Key achievements:", *single],
    ):
        depths = {text: depth for text, (depth, _) in drawn(formatted(a_cv(*bullets))).items()}
        assert depths.pop(str(bullets[0])) == 0
        assert depths == {"New warehouse": 0, "Opened the site": 1, "Hired a team": 1}


def test_points_whose_line_became_a_heading_stand_at_the_edge() -> None:
    d = docx.Document()
    d.add_paragraph("Dana Lim")
    _bullet(d, "Projects", 0, 720)
    _bullet(d, "Opened the site in Shah Alam", 1, 1440)
    _bullet(d, "Rows of racks for a thousand pallets", 2, 2160)
    _bullet(d, "Moved the order desk", 1, 1440)
    source = io.BytesIO()
    d.save(source)
    points = ["Opened the site in Shah Alam", "Rows of racks for a thousand pallets", "Moved the order desk"]
    result = formatted(a_cv({"heading": "Projects", "bullets": points}), source.getvalue())
    assert drawn(result) == {points[0]: (0, 720), points[1]: (1, 1440), points[2]: (0, 720)}


def test_the_first_step_in_has_a_hollow_bullet() -> None:
    result = formatted(a_cv(*ACHIEVEMENTS))
    assert result.docxBase64 is not None
    numbering = docx.Document(io.BytesIO(base64.b64decode(result.docxBase64))).part.numbering_part.element
    [ref] = numbering.xpath("./w:num[@w:numId='47']/w:abstractNumId/@w:val")
    sign = {
        lvl.get(qn("w:ilvl")): (
            lvl.find(qn("w:lvlText")).get(qn("w:val")),
            lvl.find(qn("w:rPr")).find(qn("w:rFonts")).get(qn("w:ascii")),
        )
        for lvl in numbering.xpath(f"./w:abstractNum[@w:abstractNumId='{ref}']/w:lvl")
    }
    assert sign["0"] == ("\uf0b7", "Symbol"), "the filled dot"
    assert sign["1"] == ("o", "Courier New"), "Word's own hollow bullet"
    assert sign["2"] == ("\uf0a7", "Wingdings"), "the small square"
