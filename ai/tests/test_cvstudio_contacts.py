"""No way to reach the candidate in a formatted CV: a line of contact details
is never put back as a job, details anywhere are swept, and the Word file is
read again before it is sent. Made-up people and numbers only."""

from __future__ import annotations

import copy
import json
import time
from typing import Any

import pytest

from hiringplug_ai import cvstudio
from hiringplug_ai import cvstudio_contacts as contacts
from hiringplug_ai.contact_details import Known
from hiringplug_ai.phone_numbers import is_dates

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
    first = out["work_experiences"][0]
    assert (
        out["candidate"]["current_company"] == first["company"]
    )  # the first real job's, as the renderer does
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
    monkeypatch.setattr(contacts, "swept", lambda cv, *_, **__: cv)
    cv = answer(phone="+60 12-345 6789")
    cv["work_experiences"][0]["roles"][0]["bullets"].append("Call 012-3456789.")
    result = run(FakeAI(json.dumps(cv)), job(), a_docx(TOP.format(line="Kuala Lumpur") + JOBS))
    assert result.docxBase64 is None
    assert "still show the candidate's phone" in (result.error or "")


DATES = [
    "Jan 2019 to Mar 2021",
    "2015 - 2016",
    "2015-2016",
    "01/2019 - 03/2021",
    "05-2019 to 06-2021",
    "04 to 2021 to 06 to 2024",  # CV Studio's writing of 04-2021 - 06-2024
    "2019.01 - 2021.03",
    "15-03-2019 to 30-06-2021",
    "201901 - 202103",
    "2019 to Present",
    "2015-2016 / 2018-2019",
    "2019-03 - 2021-06",
    "Jul 2021 to Present (serving notice)",
    "Mac 2019 to Kini",
    "Mar 2019 to Jun 2021 (2+1 years contract)",
    "01/Sep 2015 to 30/Jun 2018",  # CV Studio's writing of 01/09/2015 - 30/06/2018
    "Sep 2015 to 30 Jun 2018",
    "05 January 2015 to 20 December 2018",
    "Jan 2017 to 31 Mac 2019",
    "Apr 2019 to 31 Disember 2021",
    "1 Mei 2019 to 31 Ogos 2021",
    "01.09.15 - 30.06.18",
    "1/9/15 - 30/6/18",
    "01 Sep 15 - 30 Jun 18",
    "042019 - 062021",
    # Short, or with how long it lasted: their digits alone could be a number to call.
    "02/15 to 03/17 (2 years)",
    "02.15 to 03.17 | 2 yrs 1 mth",
    "02 to 15 to 03 to 17, 2 years",
    "02/15 to 03/17 (6 to month contract)",
    "0215 to 0317",
    "98/99 to 00/01",
    "3 seasons 18/19 to 20/21",
    "98/09 to 01/06",
    "150201 to 170331",
    "201905 to 2106",
    "12 to 14 Mar",
    "FY18 to 19",
    "2562 to 2564",
    "104/05 to 107/06",
    # The length written short.
    "0215 to 0821 | 6y",
    "0215 to 0821, 1y",
    "0215 to 0821 (6y 3m)",
]


@pytest.mark.parametrize("dates", DATES)
def test_a_job_with_real_dates_is_kept_wherever_it_was(dates: str) -> None:
    assert contacts.is_job({"date_range": dates, "company": "Contoh Logistik", "title": "Malaysia"})
    cv = answer(phone="2015 - 2019", email="dana.lim@example.com")
    cv["work_experiences"][0] |= {"date_range": dates, "roles": []}
    out = contacts.swept(cv, f"DANA LIM\ndana.lim@example.com\n{dates} | Contoh Logistik | Malaysia")
    assert out["work_experiences"][0]["date_range"] == dates


@pytest.mark.parametrize("dates", [*DATES, "15 - 18", "2-3 days", "3-4 semesters"])
def test_a_school_keeps_its_place_whatever_its_dates(dates: str) -> None:
    cv = answer(email="dana.lim@example.com")
    school = {"date_range": dates, "institution": "Universiti Contoh", "qualification": "BSc"}
    cv["education"] = [school]
    source = f"DANA LIM\ndana.lim@example.com\n\nEDUCATION\n{dates}\nUniversiti Contoh"
    assert contacts.swept(cv, source)["education"] == [school]


@pytest.mark.parametrize(
    ("superiors", "digits"),
    [
        (("En. Ahmad 0198765432", "Ms Tan 0123334444"), ("8765", "3334")),
        (("Jose Santos 0998-765-4321", "Ahmad 0917 123 4567"), ("4321", "4567")),
        (("Ahmad 0812-3456-7890", "Budi 081398765432"), ("7890", "9876")),
        (("Tan Mei Ling 9876 5432", "Arun 98765 43210"), ("5432", "3210")),
        (("En. Ahmad 019-876 5432", "Ms Tan (0123334444)"), ("5432", "3334")),
    ],
)
def test_a_superiors_number_beside_a_job_is_not_shown(
    superiors: tuple[str, str], digits: tuple[str, str]
) -> None:
    """ "Period | Company | Position | Superior & Contact No.": an application form's table."""
    rows = [
        ("Sep 2021 - Jul 2026", "Contoh Logistik Sdn Bhd", "Senior Engineer"),
        ("Jan 2018 - Aug 2021", "Northwind Trading Sdn Bhd (201801012345)", "Test Analyst"),
    ]
    table = [
        line
        for (when, company, role), who in zip(rows, superiors, strict=True)
        for line in (f"{when} | {company} | {role} | {who}", "\u2022 Built the routing of parcels in Java.")
    ]
    source = "\n".join(
        [
            "DANA LIM",
            "012-345 6789 | dana.lim@example.com",
            "",
            "EMPLOYMENT HISTORY",
            "Period | Company | Position | Superior & Contact No.",
            *table,
        ]
    )
    parsed = answer(phone="012-345 6789", email="dana.lim@example.com")
    parsed["work_experiences"] = [
        {
            "date_range": when.replace(" - ", " to "),
            "company": company,
            "roles": [{"title": role, "bullets": [{"text": "Built the routing of parcels in Java."}]}],
        }
        for when, company, role in rows
    ]
    cv = cvstudio.after_parse(parsed, source, correct_language=False)["data"]
    docx = cvstudio.render(cv, alignment="left", bullet_levels=[])
    text = cvstudio.word_text(docx)
    assert "Senior Engineer" in text
    assert "Test Analyst" in text
    assert "201801012345" in text  # the company's registration, not a phone
    assert not any(part in text for part in digits)
    assert "Ahmad" not in text


@pytest.mark.parametrize(
    ("dates", "company", "title"),
    [
        ("M: 012 to 345 6789", "WeChat: danalim88", ""),
        ("电话: 012 to 345 6789", "in/dana-lim-4b7a21", "KL"),
        ("(65) 9123 2018", "Singapore", "Singapore"),
        ("03 to 2012 5678", "dana.lim @ example.com", "Kuala Lumpur"),
        ("900312 to 14 to 5678", "Malaysian", "Chinese"),
        ("12-03-1990", "Single", "Malaysian"),
        ("12 to 3A, Jalan Contoh", "50450 Kuala Lumpur", "Malaysia"),
    ],
)
def test_no_way_of_writing_particulars_is_a_job(dates: str, company: str, title: str) -> None:
    assert not contacts.is_job({"date_range": dates, "company": company, "title": title})


def test_years_are_never_the_candidates_phone() -> None:
    """In a CV without a number CV Studio takes the first long one: a job's years."""
    assert is_dates("2021 - 2026")
    source = "DANA LIM\nKuala Lumpur | dana.lim@example.com\n\n" + JOBS.replace(
        "Sep 2021 - Jul 2026", "2021 - 2026"
    ).replace("Jan 2021 - Jun 2021", "2018 - 2021")
    parsed = answer()
    parsed["work_experiences"][0]["date_range"] = "2021 to 2026"
    parsed["work_experiences"][1]["date_range"] = "2018 to 2021"
    cv = cvstudio.after_parse(parsed, source, correct_language=False)["data"]
    assert [job["date_range"] for job in cv["work_experiences"]] == ["2021 to 2026", "2018 to 2021"]
    assert cv["candidate"]["phone"] == ""


def test_an_amount_is_never_the_candidates_phone() -> None:
    amount = "Managed a budget of RM 50 000 000 for the plant."
    source = "DANA LIM\ndana.lim@example.com\n\n" + JOBS + f"\n\u2022 {amount}"
    parsed = answer()
    parsed["work_experiences"][1]["roles"][0]["bullets"].append(amount)
    cv = cvstudio.after_parse(parsed, source, correct_language=False)["data"]
    assert cv["candidate"]["phone"] == ""
    assert amount in str(cv["work_experiences"])
    cv = cvstudio.after_parse(answer(), "DANA LIM\n012-345 6789\n\n" + JOBS, correct_language=False)["data"]
    assert cv["candidate"]["phone"] == "012-345 6789"  # one the AI missed is kept


DANA = {
    "name": "Dana Lim",
    "phone": "+60 12-345 6789",
    "email": "dana.lim@example.com",
    "linkedin": "linkedin.com/in/dana-lim-4b7a21",
}


@pytest.mark.parametrize(
    "text",
    [
        "Launched the 1300-88-2525 hotline and answered phones and emails for three brands.",
        "Grew sales from RM 1,200,000 to RM 3,400,000 between 2019 and 2021.",
        "Grew sales +35 2019 to 2021 across six branches.",
        "Lifted NPS by +42 (2019 - 2021) across all branches.",
        "Grew followers +350 2019 to 2021.",
        "Covered support shifts (GMT +8) 0900-1800 for three countries.",
        "Moved 12,000 users to SAP S/4HANA 1909 and ISO 9001:2015 by 03/2021.",
        "Deployed web.xml, .war and Node.js services to netflix.com/jobs-like boards.",
        "Portfolio: github.com/dana-lim and dana-lim.example.com",
        "Ticket 2019-0004512 and asset 40012345 closed; mobile 4G at 900/1800 MHz.",
        "Ran the company page linkedin.com/company/contoh-logistik to 5,000 followers.",
        "Grew facebook.com/northwindtrading and instagram.com/northwind.my to 50,000 followers.",
        "Cisco CCNA CSCO12345678",
        "Credential ID 12345678",
        "ITIL v4 GR671234567DL",
        "Budget: RM 1200000 - 2500000",
        "Processed 1.234.567 invoices and 123456789 records",
        "Configured HP 5406 5412 switches and HP 1910-24 2530-48 for the new office.",
        "Upgraded Windows Mobile 10.0.19041 devices for the drivers.",
        "Mobile: 1200-1500 calls daily.",
        "Mobile: 5000-6000 users",
        "Handled in/out-bound calls, WeChat mini program and Skype: daily calls",
        "Assembly line A320-200, Skype for Business 2015, Telegram bots",
        "Engineer @ Booking.com, Node.js @ Contoh.io platform, Senior_Dev @ Booking.com",
        "Telegram: bot_api, aiogram, SQL. WeChat: mini_program payments built.",
        "Handled enquiries by phone: 3000-4000 a month, email: 200.",
        "Average calls by phone: 3000 - 5000",
        "Units sold, mobile: 3500-4000, fixed: 1200",
        "Marine engines, HP: 3000-5000.",
        "WeChat: 1000-1500 enquiries daily",
        "WeChat 1200-1500 chats a day, Telegram 2000-2500",
        "Optimised the LinkedIn profile of the CEO and grew it to 12,000 followers.",
        "AWB no 016-12345675 and part no. 03-7890-1234 followed up.",
        "IP 192.168.100.200:8080, ISBN 978-3-16-148410-0, account 5123 4567 8901",
    ],
)
def test_what_a_cv_says_of_the_work_stays(text: str) -> None:
    known = Known.of(DANA)
    assert contacts.out_of(text, known) == text
    assert known.spans(text) == []


@pytest.mark.parametrize(
    "text",
    [
        "Reach her on 012\u2011345\u20116789.",
        "Reach her on 012\u200b345\u200b6789.",
        "Reach her on 012/345 6789.",
        "Tel \uff10\uff11\uff12\uff0d\uff13\uff14\uff15 \uff16\uff17\uff18\uff19",
        "0060 12 345 6789 or +60 (0)12-345 6789",
        "Write to dana.lim @ example.com.",
        "Write to dana.lim (at) example (dot) com.",
        "dana.lim\uff20example.com",
        "Email: dana.lim@\nexample.com",
        "WeChat ID: danalim88",
        "Telegram: @danalim",
        "LinkedIn: dana-lim-4b7a21",
        "in/dana-lim-4b7a21",
        "facebook.com/dana.lim.5",
        "H/P: 016 222 3344",  # another number of theirs, or a referee's
        "M: 012-999 8888 | T: 9123 4567",
        "电话: 013-345 6789",
        "Emergency contact: father 0198765432 or 0123334444",
        "Referee: Ms Tan 0917 123 4567 / 0812-3456-7890",
    ],
)
def test_every_way_of_writing_a_detail_is_found(text: str) -> None:
    known = Known.of(DANA)
    left = contacts.out_of(text, known)
    assert known.spans(left) == []
    assert not any(part in left for part in ("6789", "3344", "8888", "4567", "example", "dana", "\uff19"))


@pytest.mark.parametrize(
    "said",
    [
        "WeChat ID: sunnyday",
        "Telegram: @sunnyday",
        "Line ID: sunny.day",
        "\u5fae\u4fe1\u53f7: sunnyday",
    ],
)
def test_a_name_said_to_be_a_messengers_is_taken_out_whatever_it_is(said: str) -> None:
    assert contacts.out_of(f"{said} | Own transport", Known.of(DANA)) == "Own transport"
    assert contacts.out_of(said, Known.of(DANA)) == ""


@pytest.mark.parametrize(
    ("name", "header", "work"),
    [
        ("Dana Lim", "dana.lim@example.com | LinkedIn Profile", "Optimised the LinkedIn profile of the CEO."),
        (
            "Dana Lim",
            "Answered Instagram messages at care@example.com",
            "Answered Instagram messages hourly.",
        ),
        ("Mark Ting", "", "Led the Instagram marketing of three brands."),
        ("Chan Mei Han", "", "Grew the Telegram channel to 50,000 readers; opened a WeChat channel."),
    ],
)
def test_a_plain_word_is_nobodys_page(name: str, header: str, work: str) -> None:
    assert contacts.out_of(work, Known.of({"name": name}, source=header)) == work


@pytest.mark.parametrize(
    ("known", "shown"),
    [
        ("+852 9123 4567", "9123 4567"),
        ("+971 50 123 4567", "050-123 4567"),
        ("+886 912 345 678", "0912-345-678"),
        ("(65) 9123 4567", "9123 4567"),
        ("+673 712 3456", "712 3456"),
        ("+91 98765 43210", "98765 43210"),
        ("+62 812-3456-7890", "0812 3456 7890"),
        ("012-345 6789", "+60123456789"),
    ],
)
def test_a_known_number_is_found_as_it_is_written_at_home(known: str, shown: str) -> None:
    text = f"Call {shown} to arrange an interview."
    assert not any(c.isdigit() for c in contacts.out_of(text, Known.of({"phone": known})))


def test_a_blind_cv_edited_on_the_page_is_swept_for_who_they_are() -> None:
    cv = answer(name="Candidate", phone="[Phone Redacted]")
    cv["summary_bullets"].append("Speaks for herself: danalim88, LinkedIn: dana-lim-4b7a21, 012-345 6789")
    docx = cvstudio.render(cv, alignment="left", bullet_levels=[], identity=DANA)
    text = cvstudio.word_text(docx)
    assert "4b7a21" not in text
    assert "6789" not in text
    assert cvstudio.contacts_left(docx, cv, identity=DANA) == []


def test_two_lines_are_never_read_as_one_number() -> None:
    assert contacts.left_in("Grew the team to +35\n2019 2021 0045\n", answer()) == []


def test_a_long_text_is_read_quickly() -> None:
    for text in ("1 2 3 4 5 6 7 8 9 0 " * 5000, "a.b-c_" * 17000, "call " * 20000, "( " * 50000):
        started = time.monotonic()
        Known.of(DANA).spans(text)
        assert time.monotonic() - started < 2
