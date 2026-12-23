"""No way to reach the candidate in a formatted CV: a line of contact details
is never put back as a job, details anywhere are swept, and the Word file is
read again before it is sent. Made-up people and numbers only."""

from __future__ import annotations

import copy
import json
from typing import Any

import pytest

from hiringplug_ai import cvstudio
from hiringplug_ai import cvstudio_contacts as contacts

from .test_format_studio import FakeAI, a_docx, job, run, word_text

JOBS = """Professional Experience
Senior Engineer | Contoh Logistik Sdn Bhd | Sep 2021 - Jul 2026
Built the routing of parcels in Java and Oracle Database for banking clients.
Test Analyst | Northwind Trading Sdn Bhd | Jan 2021 - Jun 2021
Ran manual tests on products and wrote the defects down for the team.
"""
TOP = "DANA LIM\n{line}\n\nProfessional Summary\nEngineer with five years in banking systems.\n\n"


def answer(**candidate: str) -> dict[str, Any]:
    """What the AI reads: the jobs, and no contact details outside candidate."""
    return {
        "candidate": {
            "name": "Dana Lim",
            "email": "",
            "phone": "",
            "linkedin": "",
            "languages": "English",
            **candidate,
        },
        "summary_bullets": ["Engineer with five years in banking systems."],
        "work_experiences": [
            {
                "date_range": "Sep 2021 to Jul 2026",
                "company": "Contoh Logistik Sdn Bhd",
                "roles": [
                    {
                        "title": "Senior Engineer",
                        "date_range": "",
                        "reason_for_leaving": "",
                        "bullets": [
                            "Built the routing of parcels in Java and Oracle Database for banking clients."
                        ],
                    }
                ],
            },
            {
                "date_range": "Jan 2021 to Jun 2021",
                "company": "Northwind Trading Sdn Bhd",
                "roles": [
                    {
                        "title": "Test Analyst",
                        "date_range": "",
                        "reason_for_leaving": "",
                        "bullets": ["Ran manual tests on products and wrote the defects down for the team."],
                    }
                ],
            },
        ],
        "education": [],
        "skills": [],
        "certifications": [],
    }


def printed(cv: dict[str, Any]) -> str:
    """All of a CV that the template may print."""
    shown = copy.deepcopy(cv)
    for key in ("name", "email", "phone", "linkedin", "address"):
        shown["candidate"].pop(key, None)
    return json.dumps(shown, ensure_ascii=False)


CONTACT_LINES = [
    "+60 12-345 6789 | dana.lim@example.com | Malaysia | LinkedIn: linkedin.com/in/dana-lim-\n4b7a21",
    "012-345 6789 | dana.lim@example.com | Kuala Lumpur",
    "03-2012 5678 | dana.lim@example.com | Kuala Lumpur | linkedin.com/in/dana-lim-4b7a21",
    "+65 9123-4567 | Singapore | dana.lim@example.com",
    "H/P: 012-345 6789 | Email: dana.lim@example.com | Kuala Lumpur",
    "6012-345 6789 / 03-7890 1234 | dana.lim@example.com | Malaysia",
    "900312-14-5678 | Malaysian | Chinese",
    "DOB 12-03-1990 | Single | Malaysian",
]


@pytest.mark.parametrize("line", CONTACT_LINES)
def test_a_line_of_contact_details_is_never_put_back_as_a_job(line: str) -> None:
    source = TOP.format(line=line) + JOBS
    cv = cvstudio.after_parse(answer(), source, correct_language=False)["data"]
    assert [job["company"] for job in cv["work_experiences"]] == [
        "Contoh Logistik Sdn Bhd",
        "Northwind Trading Sdn Bhd",
    ]
    assert cv["candidate"]["current_company"] in ("", "Contoh Logistik Sdn Bhd")
    text = printed(cv)
    for detail in ("345 6789", "example.com", "dana-lim", "1990", "900312", "5678", "1234"):
        assert detail not in text


def test_the_word_file_shows_no_way_to_reach_them_and_the_last_real_job() -> None:
    source = TOP.format(line=CONTACT_LINES[0]) + JOBS
    ai = FakeAI(json.dumps(answer(email="dana.lim@example.com", phone="+60 12-345 6789")))
    result = run(ai, job(), a_docx(source))
    assert result.error is None
    assert result.docxBase64
    assert result.cv
    text = word_text(result.docxBase64)
    assert "345 6789" not in text
    assert "example.com" not in text
    assert "linkedin" not in text.lower()
    assert text.count("Contoh Logistik Sdn Bhd") >= 2  # the job, and the box at the top
    assert result.cv["candidate"]["phone"] == "+60 12-345 6789"  # still known to HyPlug


def test_details_the_ai_left_in_any_part_are_taken_out() -> None:
    cv = answer(phone="+60 12-345 6789", email="dana.lim@example.com")
    cv["summary_bullets"].append("Reach me at 012 345 6789 or dana.lim@example.com")
    cv["summary_bullets"].append("Led six people (WhatsApp: wa.me/60123456789) in two offices.")
    cv["work_experiences"][0]["roles"][0]["bullets"].append(
        {"heading": "Contact: 0123456789", "bullets": ["Wrote to arif.rahman@example.com for the tender."]}
    )
    cv["skills"] = [
        {"category": "Links", "items": "https://www.linkedin.com/in/dana-lim-4b7a21 | Java | SQL"}
    ]
    cv["candidate"]["current_company"] = "dana.lim@example.com"
    out = contacts.swept(cv)
    assert out["summary_bullets"] == [
        "Engineer with five years in banking systems.",
        "Led six people in two offices.",
    ]
    assert out["work_experiences"][0]["roles"][0]["bullets"][1]["bullets"] == ["Wrote to for the tender."]
    assert out["skills"][0]["items"] == "Java | SQL"
    assert out["candidate"]["current_company"] == ""  # the renderer takes the first job's
    assert contacts.swept(out) == out
    assert not contacts.left_in(printed(out), cv)


def test_a_cv_kept_with_the_false_job_is_clean_when_laid_out_again() -> None:
    """One formatted before 1.254.5, whose kept content has it."""
    cv = answer(phone="+60 12-345 6789", email="dana.lim@example.com")
    title = "Malaysia | LinkedIn: linkedin.com/in/dana-lim-"
    cv["work_experiences"].insert(
        0,
        {
            "date_range": "+60 12 to 345 6789",
            "company": "dana.lim@example.com",
            "roles": [{"title": title, "date_range": "", "reason_for_leaving": "", "bullets": []}],
        },
    )
    cv["candidate"] |= {"current_company": "dana.lim@example.com", "current_position": title}
    docx = cvstudio.render(cv, alignment="left", bullet_levels=[])
    assert cvstudio.contacts_left(docx, cv) == []
    text = cvstudio.word_text(docx)
    assert "345 6789" not in text
    assert "Malaysia" not in text
    assert text.count("Contoh Logistik Sdn Bhd") >= 2


def test_a_word_file_that_still_shows_a_detail_is_not_sent(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(contacts, "swept", lambda cv, source="": cv)
    cv = answer(phone="+60 12-345 6789")
    cv["work_experiences"][0]["roles"][0]["bullets"].append("Call 012-3456789.")
    result = run(FakeAI(json.dumps(cv)), job(), a_docx(TOP.format(line="Kuala Lumpur") + JOBS))
    assert result.docxBase64 is None
    assert "still show the candidate's phone" in (result.error or "")


@pytest.mark.parametrize(
    "dates",
    [
        "Jan 2019 to Mar 2021",
        "2015 - 2016",
        "2015-2016",
        "01/2019 - 03/2021",
        "05-2019 to 06-2021",
        "2019.01 - 2021.03",
        "15-03-2019 to 30-06-2021",
        "201901 - 202103",
        "05/19 - 06/21",
        "2019 to Present",
        "2015-2016 / 2018-2019",
        "2019-03 - 2021-06",
    ],
)
def test_real_dates_are_not_phone_numbers(dates: str) -> None:
    assert not contacts.is_number_not_date(dates)
    assert contacts.is_job({"date_range": dates, "company": "Contoh Logistik", "title": "Analyst"})


@pytest.mark.parametrize(
    "text",
    [
        "Launched the 1300-88-2525 hotline and answered phones and emails for three brands.",
        "Grew sales from RM 1,200,000 to RM 3,400,000 between 2019 and 2021.",
        "Grew sales +35 2019 to 2021 across six branches.",
        "Moved 12,000 users to SAP S/4HANA 1909 and ISO 9001:2015 by 03/2021.",
        "Deployed web.xml, .war and Node.js services to netflix.com/jobs-like boards.",
        "Portfolio: github.com/dana-lim and dana-lim.example.com",
        "Ticket 2019-0004512 and asset 40012345 closed; mobile 4G at 900/1800 MHz.",
        "Ran the company page linkedin.com/company/contoh-logistik to 5,000 followers.",
    ],
)
def test_what_a_cv_says_of_the_work_stays(text: str) -> None:
    known = contacts.Contacts.of(answer(phone="+60 12-345 6789"))
    assert known.out_of(text) == text
    assert known.shown_in(text) == []


def test_two_lines_are_never_read_as_one_number() -> None:
    assert contacts.left_in("Grew the team to +35\n2019 2021 0045\n", answer()) == []
