"""cv.find_contacts: which formatted CVs made before 1.254.5 show how to reach
the candidate, told by the rules that keep it out of new ones. All made up."""

from __future__ import annotations

import copy
import re
from typing import Any

import pytest

from hiringplug_ai import cvstudio_contacts as contacts
from hiringplug_ai.contracts import CvContactsFoundJob, CvFindContactsJob, JobKind
from hiringplug_ai.jobs import find_contacts

from .test_cvstudio_contacts import DATES, answer
from .test_render_studio import deps

DANA = {
    "name": "Dana Lim",
    "email": "dana.lim@example.com, d.lim@example.com",
    "phone": "+60 12-345 6789 / 03-7890 1234",
    "linkedin": "https://www.linkedin.com/in/dana-lim-4b7a21",
}
NOBODY = {"name": "", "email": "", "phone": "", "linkedin": ""}
FALSE_JOB = {
    "date_range": "+60 12 to 345 6789",
    "company": "dana.lim@example.com",
    "roles": [{"title": "Malaysia | LinkedIn: linkedin.com/in/dana-lim-", "bullets": []}],
}


def shows(
    cv: dict[str, Any] | None = None, text: str | None = None, reach: dict[str, str] = DANA
) -> list[str]:
    doc = "doc_01jbz6w0m0k8q9x2r3s4t5v6w7"
    ask = {"documentId": doc, "cv": cv, "text": text, "reach": reach}
    [answered] = find_contacts.run(
        CvFindContactsJob.model_validate({"after": "", "last": doc, "cvs": [ask]}), deps()
    )
    assert (answered.queue, answered.kind) == ("core", JobKind.cv_contacts_found)
    assert isinstance(answered.payload, CvContactsFoundJob)
    assert answered.payload.last == doc, "where to go on from"
    return [kind.value for kind in answered.payload.cvs[0].shows]


def leaked(*jobs: dict[str, Any], **more: Any) -> dict[str, Any]:
    cv = answer(phone="+60 12-345 6789", email="dana.lim@example.com")
    cv["work_experiences"] = [*copy.deepcopy(jobs), *cv["work_experiences"]]
    return {**cv, **more}


def test_a_line_of_contact_details_read_as_the_first_job_is_found() -> None:
    assert shows(answer(phone="+60 12-345 6789", email="dana.lim@example.com")) == [], "what is not printed"
    assert shows(leaked(FALSE_JOB)) == ["phone", "email", "linkedin"]
    assert shows(leaked(FALSE_JOB), reach=NOBODY) == ["phone", "email", "linkedin"], "known to HyPlug or not"


@pytest.mark.parametrize(
    ("job", "kinds"),
    [
        # A page's header read as a job, its number cut over two cells, with the bullets under it.
        (
            {"date_range": "6789", "company": "+60 12-345", "roles": [{"title": "Analyst", "bullets": []}]},
            ["phone"],
        ),
        (
            {"date_range": "12 to 3A, Jalan Ampang", "company": "50450 Kuala Lumpur", "roles": []},
            ["personal"],
        ),
        ({"date_range": "", "company": "Telegram: @danalim88", "roles": []}, ["messaging"]),
        ({"date_range": "", "company": "wa.me/60123456789", "roles": []}, ["messaging"]),
    ],
)
def test_other_lines_read_as_a_job_are_found_and_taken_out(job: dict[str, Any], kinds: list[str]) -> None:
    cv = leaked(job)
    assert shows(cv) == kinds
    clean = contacts.swept(cv, identity=DANA)
    assert clean["work_experiences"] == answer()["work_experiences"]
    assert shows(clean) == []


@pytest.mark.parametrize(
    ("dates", "company", "kinds"),
    [
        # What a blind CV kept of it: a number no rule blanked, an identity number, nothing but blanks.
        ("03 to 8090 7060 ext 1234", "[Email Redacted]", ["phone"]),
        ("Tel: 03 to 1234 5678 (H) 012 to [Phone Redacted] (M)", "[Email Redacted]", ["phone"]),
        ("IC: 900101 to 14 to 5678", "[Company]", ["personal"]),
        ("Blk 1234 Contoh Avenue 4 #12 to 34 Singapore 560123", "[Company]", ["personal"]),
        ("+60 12 to [Phone Redacted]", "[Email Redacted]", ["personal"]),
    ],
)
def test_a_blind_cvs_false_first_job_is_found_and_taken_out(
    dates: str, company: str, kinds: list[str]
) -> None:
    false = {
        "date_range": dates,
        "company": company,
        "roles": [{"title": "[Link Redacted]", "bullets": []}],
    }
    cv = leaked(false)
    cv["candidate"] |= {"name": "CANDIDATE", "email": "", "phone": "", "current_company": company}
    assert shows(cv) == kinds
    clean = contacts.swept(cv, identity=DANA)
    assert clean["work_experiences"] == answer()["work_experiences"]
    assert clean["candidate"]["current_company"] == "Contoh Logistik Sdn Bhd"
    assert shows(clean) == []


@pytest.mark.parametrize(
    "point",
    [
        "PO Number:\n019-876 5432",  # by itself on its line it reads as a number to call
        "Ordered under PO Number:\r\n019-876 5432 in 2019 to 2021",
        "Ran the stores, dana.lim@example.com+60 19-876 5432",  # it does once the email before it is gone
    ],
)
def test_what_is_found_is_gone_once_it_is_cleaned(point: str) -> None:
    """Else HyPlug would find its own clean copy again, and clean it again, without end."""
    cv = answer()
    cv["summary_bullets"] = [point, "Engineer with five years in banking systems."]
    assert shows(cv) in (["phone"], ["email"])
    clean = contacts.swept(cv, identity=DANA)
    assert shows(clean) == []
    assert contacts.swept(clean, identity=DANA) == clean
    assert "5432" not in str(clean["summary_bullets"])


def test_a_header_read_as_a_job_with_another_jobs_bullets_goes_whole() -> None:
    real = answer()["work_experiences"]
    bullets = [b for job in real for b in job["roles"][0]["bullets"]]
    header: dict[str, Any] = {
        "date_range": "6789",
        "company": "+60 12-345",
        "roles": [{"title": "Analyst", "bullets": bullets}],
    }
    cv = leaked(header)
    assert shows(cv) == ["phone"]
    assert contacts.swept(cv, identity=DANA)["work_experiences"] == real
    header["roles"][0]["bullets"] = [*bullets, "Trained three new analysts."]  # said nowhere else: it stays
    assert "Trained three new analysts." in str(contacts.swept(leaked(header), identity=DANA))


def test_the_box_at_the_top_is_the_first_real_jobs_again() -> None:
    cv = leaked(FALSE_JOB)
    cv["candidate"] |= {"current_company": FALSE_JOB["company"], "current_position": ""}
    box = contacts.swept(cv, identity=DANA)["candidate"]
    assert (box["current_company"], box["current_position"]) == ("Contoh Logistik Sdn Bhd", "Senior Engineer")


# The length beside them, and the two ends set apart, in less usual ways.
ODD_DATES = [
    "0215 to 0821 / 3 years",
    "0215 to 0821 approx 6 years",
    "0824 / 0426 (2年)",
    "0221 > 0123 (1年3个月)",
    "0908 → 0912 (4年)",
    "0215 hingga 0821",
    "070897 -> 250599 (32 mths)",
    "03/2563 / 04/2565: 2 years",
]


@pytest.mark.parametrize("dates", [*DATES, *ODD_DATES])
def test_a_job_or_a_school_with_real_dates_is_not_a_contact_detail(dates: str) -> None:
    job = {
        "date_range": dates,
        "company": "Bluewater Logistics",
        "roles": [{"title": "Clerk", "bullets": []}],
    }
    cv = answer()
    cv["work_experiences"].append(job)
    cv["education"] = [{"date_range": dates, "institution": "Contoh University", "degree": "BSc"}]
    assert shows(cv) == []
    assert contacts.swept(cv, identity=DANA) == cv


@pytest.mark.parametrize(
    ("dates", "kinds"),
    [
        ("Part 1 to 2", ["personal"]),
        ("9101 to 1204", ["phone"]),
        ("9123 to 4567", ["phone"]),
        # A 0 in front makes no phone of what may be dates, set apart in a way not foreseen.
        ("070897 .. 250599", ["phone"]),
    ],
)
def test_a_job_with_odd_dates_and_nothing_else_is_told_and_stays(dates: str, kinds: list[str]) -> None:
    """It may be a real one: HyPlug takes nothing out, so a person looks at it."""
    cv = answer()
    cv["work_experiences"].append(
        {"date_range": dates, "company": "Bluewater Logistics", "roles": [{"title": "Clerk", "bullets": []}]}
    )
    assert shows(cv) == kinds
    assert contacts.swept(cv, identity=DANA) == cv


@pytest.mark.parametrize(
    ("job", "phone"),
    [
        ({"date_range": "9123 to 4567", "company": "Singapore"}, "+65 9123 4567"),  # known to be theirs
        ({"date_range": "2562 to 2564", "company": "Hong Kong"}, "+852 2562 2564"),
        ({"date_range": "+65 9123 4567", "company": "Singapore"}, ""),  # written as only a number is
        ({"date_range": "0987 654 321", "company": "Ho Chi Minh City"}, ""),
        ({"date_range": "9123 to 4567", "company": "someone@example.com"}, ""),  # beside another detail
        ({"date_range": "9123 to 4567", "company": "[Email Redacted]"}, ""),
    ],
)
def test_a_job_that_is_surely_a_number_goes(job: dict[str, Any], phone: str) -> None:
    cv = leaked({**job, "roles": [{"title": "Analyst", "bullets": []}]})
    cv["candidate"]["phone"] = ""
    reach = {**NOBODY, "phone": phone}
    assert "phone" in shows(cv, reach=reach)
    assert contacts.swept(cv, identity=reach)["work_experiences"] == answer()["work_experiences"]


@pytest.mark.parametrize(
    ("dates", "still_there"),
    [
        ("Jan 2019 to Present", True),
        ("Mac 2019 to Kini", True),
        ("Since 2019", True),
        ("Jan 2019 to Mar 2021", False),
        ("02/15 to 03/17", False),
        ("", None),  # it does not say: as it was
    ],
)
def test_the_box_says_whether_they_are_still_in_the_first_real_job(
    dates: str, still_there: bool | None
) -> None:
    """CV Studio had "last" from the contact line's figures."""
    for was in (False, True):
        cv = leaked(FALSE_JOB)
        cv["candidate"] |= {"is_employed": was, "current_company": "Contoh Logistik Sdn Bhd"}
        cv["work_experiences"][1]["date_range"] = dates
        box = contacts.swept(cv, identity=DANA)["candidate"]
        assert box["is_employed"] is (was if still_there is None else still_there)
        cv["work_experiences"].pop(0)
        assert contacts.swept(cv, identity=DANA)["candidate"]["is_employed"] is was, "no line taken out"


def test_real_work_is_not_a_contact_detail() -> None:
    cv = answer()
    cv["summary_bullets"] = [
        "Grew sales from RM 1 200 000 to 3 400 000 in 2019 to 2021.",
        "Licence no. 013-2468101, ISO 9001:2015, SAP S/4HANA 1909.",
        "Cut calls by phone from 3000-4000 a month to 1200.",
    ]
    cv["work_experiences"].append(
        {"date_range": "05-2019 to 06-2021", "company": "Contoh.com Sdn Bhd", "roles": [{"title": "Lead"}]}
    )
    assert shows(cv) == []


@pytest.mark.parametrize(
    "said",
    [
        "Green Card registered in 2019, 0120190101, for site work.",
        "Mobile crane operator 0198765432",
        "Reach truck operator 0198765432",
        "Ran the site 019-876 5432 for Contoh Berhad",
    ],
)
def test_a_number_in_doubt_is_told_and_stays_in_a_cv_made_earlier(said: str) -> None:
    """It may be a registration's: HyPlug takes the rest out, and a person looks at it."""
    cv = leaked(FALSE_JOB, summary_bullets=["Site supervisor.", said])
    cv["certifications"] = ["CIDB Green Card", "0120190101"]
    clean = contacts.swept(cv, identity=DANA, earlier=True)
    assert clean["work_experiences"] == answer()["work_experiences"], "the false job goes"
    assert clean["summary_bullets"] == cv["summary_bullets"]
    assert clean["certifications"] == cv["certifications"]
    assert shows(clean) == ["phone"], "found again, so listed for a person"
    assert contacts.swept(clean, identity=DANA, earlier=True) == clean
    printed = "\n".join([said, "0120190101", "someone@example.com"])
    assert contacts.left_in(printed, cv, identity=DANA, earlier=True) == ["email"], "no reason not to save it"
    # In a new CV, or one a person just edited, it goes as ever.
    assert "5432" not in str(contacts.swept(cv, identity=DANA)["summary_bullets"])
    assert "phone" in contacts.left_in(printed, cv, identity=DANA)


@pytest.mark.parametrize(
    "said",
    [
        "Dana Lim 012-345 6789",  # known to be theirs
        "Dana Lim +60 19-876 5432",
        "Reach her on 019-876 5432",
        "Contact Mr Tan at 0198765432",
        "Dana Lim 0198765432 (HP)",
        "Bluewater Logistics (DID 03-8090 5432)",
        "Dana Lim 0198765432 | someone@example.com",  # another detail beside it
        "Tel: 03-1234 5678 (H) 019-876 5432 (M)",
        "0198765432",
    ],
)
def test_a_number_that_is_surely_a_phone_goes_from_a_cv_made_earlier(said: str) -> None:
    cv = answer()
    cv["summary_bullets"] = [said, "Site supervisor."]
    cv["skills"] = [{"category": "Contact No", "items": "0198765432"}]
    assert shows(cv)[0] == "phone"
    clean = contacts.swept(cv, identity=DANA, earlier=True)
    assert shows(clean) == []
    assert not re.search(r"6789|5432|5678|example", str([clean["summary_bullets"], clean["skills"]]))


@pytest.mark.parametrize(
    "said",
    [
        "WhatsApp me on 9553 9081 (SG)",
        "Contact me at 9553 9081",
        "My number is 138 5553 9081",
        "Mobile 9553 9081 anytime",
        "9553 9081 (SG)",
        "SG: 9553 9081",
        "(M) 9553 9081",
        "Sila hubungi saya di 60125539081",
        "Dana Lim 9553 9081",
        "98555 39081, Dana Lim",
        "Kuala Lumpur | 9553 9081",
        "60125539081",
        "018 to 9623746",  # CV Studio's writing of 018-9623746
    ],
)
def test_a_number_hyplug_does_not_know_is_told_and_stays_in_a_cv_made_earlier(said: str) -> None:
    """It has no "+" and no 0 in front: any figure looks so, so a person looks at it."""
    alone = answer()
    alone["summary_bullets"] = [said, "Site supervisor."]
    assert shows(alone) == ["phone"]
    assert contacts.swept(alone, identity=DANA, earlier=True) == alone, "nothing is taken out for it"
    cv = leaked(FALSE_JOB, summary_bullets=alone["summary_bullets"])
    clean = contacts.swept(cv, identity=DANA, earlier=True)
    assert clean["work_experiences"] == answer()["work_experiences"], "the false job goes"
    assert shows(clean) == ["phone"], "found again, so the clean CV is a person's to do"


def test_a_company_with_a_superiors_number_is_told() -> None:
    cv = answer()
    cv["work_experiences"][0]["company"] = "Contoh Berhad, Farah Aziz 9553 9081"
    assert shows(cv) == ["phone"]


@pytest.mark.parametrize(
    ("said", "left"),
    [
        ("someone@example.com 9553 9081", ""),
        ("9553 9081 / someone@example.com", ""),
        ("Kuala Lumpur | 60125539081 | Email: someone@example.com", "Kuala Lumpur"),
        ("Tel: 019-876 5432 or 9553 9081", ""),
        # Not beside it: words stand between.
        ("Wrote to someone@example.com of 9553 9081 units", "Wrote to of 9553 9081 units"),
        ("someone@example.com, staff no. 95539081", "staff no. 95539081"),
    ],
)
def test_a_plain_number_beside_an_email_goes_with_it(said: str, left: str) -> None:
    cv = answer()
    cv["summary_bullets"] = ["Site supervisor.", said]
    assert ("phone" in shows(cv)) is not bool(re.search(r"9081", left)), "told when it goes"
    clean = contacts.swept(cv, identity=DANA, earlier=True)
    assert clean["summary_bullets"] == ["Site supervisor.", *([left] if left else [])]
    assert shows(clean) == []


@pytest.mark.parametrize(
    "said",
    [
        "Processed 9553 9081 records a year.",
        "Managed mobile sales of 95 539 081 a year.",
        "HP: 3000-5000, kVA: 200",
        "HP 5406 5412 switches",
        "HS code 8517.12.0000, 8471.30.1000",
        "Text 5000-6000 SMS a day",
        "Forklift licence no. 8471 3012",
        "Project 81234567, Contract 91234567",
        "Contact centre of 40 for 81234567 accounts",
        "Loan 9553908112 restructured",
        "2015 2019, 201503 201906",
    ],
)
def test_a_figure_of_the_work_is_not_told(said: str) -> None:
    cv = answer()
    cv["summary_bullets"] = [said]
    cv["certifications"] = [said]
    assert shows(cv) == []
    assert contacts.swept(cv, identity=DANA, earlier=True) == cv


def test_a_number_next_to_a_line_with_an_email_is_a_phone() -> None:
    cv = answer()
    cv["certifications"] = ["Dana Lim 0198765432", "someone@example.com"]
    assert contacts.swept(cv, identity=DANA, earlier=True)["certifications"] == ["Dana Lim"]


def test_an_amount_kept_as_their_phone_is_not_taken_for_one() -> None:
    """Before 1.254.5 a CV that named no phone had its first long number for one."""
    cv = answer(phone="50 000 000")
    cv["summary_bullets"] = ["Managed a budget of RM 50 000 000 for the plant."]
    assert shows(cv) == []
    assert shows(cv, reach={**DANA, "phone": "50 000 000"}) == ["phone"], "one HyPlug has as theirs is"


def test_a_file_whose_words_are_not_kept_is_read_for_the_candidates_own() -> None:
    letterhead = "Northwind Recruitment | Tel: 03-2161 0000 | +60 3-2161 0000"
    assert shows(text=f"{letterhead}\nDANA LIM\n2019 to 2021 | Bluewater Logistics") == []
    assert shows(text="Mobile: 012 345 6789") == ["phone"]
    assert shows(text="Office 03 7890 1234") == ["phone"], "the other one they sent"
    assert shows(text="+60 11 to 1234 5678 | someone@example.com") == ["phone", "email"], "a false job"
    assert shows(text="LinkedIn: dana-lim-4b7a21") == ["linkedin"]
    assert shows(text="") == []
