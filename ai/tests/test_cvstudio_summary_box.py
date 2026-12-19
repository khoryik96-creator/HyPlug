"""The About Him / Her box is a plain light purple box (1.227.0): the
picture it was drawn on (a faded open mouth and hands) is left out of the
drawing, Word's older copy of it and the file, and the box keeps its place
and its white panel. All text is invented."""

from __future__ import annotations

import io
import re
import zipfile
from typing import Any

from hiringplug_ai import cvstudio

ROLE = {
    "title": "Infrastructure Engineer",
    "date_range": "Jun 2022 to Present",
    "bullets": ["Runs the servers."],
}
SHORT = ["Infrastructure engineer with cloud operations experience."]
LONG = ["A point long enough. " * 12] * 14  # the box at its largest


def cv(summary: list[str]) -> dict[str, Any]:
    return {
        "candidate": {"name": "Avery Example", "position": "Infrastructure Engineer", "company": "Contoh"},
        "summary_bullets": summary,
        "work_experiences": [{"company": "Contoh", "date_range": "Jun 2022 to Present", "roles": [ROLE]}],
        "education": [],
        "certifications": [],
        "skills": [],
    }


def word_file(summary: list[str]) -> zipfile.ZipFile:
    return zipfile.ZipFile(io.BytesIO(cvstudio.render(cv(summary), alignment="left", bullet_levels=[])))


def test_the_summary_box_is_plain_light_purple() -> None:
    for summary in (SHORT, LONG):
        with word_file(summary) as z:
            body = z.read("word/document.xml").decode()
            names = z.namelist()
        assert "<pic:pic" not in body, "no picture in the drawing"
        assert "<a:blip" not in body
        assert "<v:imagedata" not in body, "nor in Word's older copy"
        assert '<a:srgbClr val="EAEAFE"/>' in body, "the box is filled light purple"
        assert 'fillcolor="#EAEAFE"' in body
        assert summary[0].strip() in body, "the summary is in the box"
        assert "word/media/image1.png" not in names, "the picture's files are left out"
        assert "word/media/image2.png" not in names
        assert "word/media/image3.png" in names, "the footer's logo stays"
        assert "o:gfxdata" not in body, "nor packed in Word's older copy, where the picture was kept again"


def test_the_word_file_names_no_missing_picture() -> None:
    with word_file(SHORT) as z:
        names = set(z.namelist())
        for rels in [n for n in names if n.endswith(".rels")]:
            folder = rels.replace("_rels/", "").removesuffix(".rels").rsplit("/", 1)[0]
            for target in re.findall(r'Target="(media/[^"]+)"', z.read(rels).decode()):
                assert f"{folder}/{target}" in names, f"{rels} names {target}, which is in the file"


def test_every_picture_the_document_names_is_in_it() -> None:
    with word_file(SHORT) as z:
        body = z.read("word/document.xml").decode()
        rels = z.read("word/_rels/document.xml.rels").decode()
    ids = set(re.findall(r'\bId="([^"]+)"', rels))
    named = set(re.findall(r'\br:(?:id|embed)="([^"]+)"', body))
    assert named <= ids, f"named in the document but not in the file: {sorted(named - ids)}"
