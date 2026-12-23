"""Nationality and Country fields that are not the candidate's, or not where
they live: a relative's nationality, a project's country, a nationality
written in a table or under its label."""

from __future__ import annotations

import pytest

from hiringplug_ai.contracts import ParsedProfile
from hiringplug_ai.parsing import parse_cv
from hiringplug_ai.parsing.layout import read_lines
from hiringplug_ai.parsing.location import location
from hiringplug_ai.parsing.particulars import without_origins

from .test_parsing import v

JOB = "\n\nWork Experience\nSite Engineer\nContoh Logistik\nJan 2019 - Present\n- Built roads\n"
MALAYSIAN_PHONE = "Arif Rahman\narif@example.com\n012-345 6789"


def read(header: str) -> ParsedProfile:
    return parse_cv(f"Arif Rahman\n{header}{JOB}")


@pytest.mark.parametrize(
    ("phone", "home"), [("012-345 6789", "MY"), ("+60 12-345 6789", "MY"), ("+65 9123 4567", "SG")]
)
@pytest.mark.parametrize(
    "section",
    [
        "Projects\nProject Name: Harbour upgrade\nCity: Doha\nCountry: Qatar\nRole: Site Engineer",
        "Personal Projects\nName: Weather app\nCountry: Qatar",
        "Certifications\nName: PMP\nCountry: Jordan",
        "Volunteering\nName: Clean Water\nCity: Nakuru\nCountry: Kenya",
        "Volunteer Work\nName: Clean Water\nCountry: Kenya",
        "Emergency Contact\nName: Mei Tan\nCountry: Kenya",
        "Personal Particulars\nCity: Ipoh\nCompany: Contoh Logistik\nCountry: Qatar",
    ],
)
def test_the_country_of_a_project_or_a_certificate_is_not_theirs(section: str, phone: str, home: str) -> None:
    assert v(parse_cv(f"Arif Rahman\n{phone}{JOB}\n{section}\n").residenceCountry) == home
    assert parse_cv(f"Arif Rahman\narif@example.com{JOB}\n{section}\n").residenceCountry is None


@pytest.mark.parametrize(
    "job",
    [
        "Company: Contoh Logistik\nCountry: Qatar\nPosition: Site Engineer",
        "Client: Northwind Trading Sdn Bhd\nCountry: Qatar",
        "Current Employer | Contoh Logistik\nCountry | Qatar",
        "Site Engineer, Jan 2019 - Present\nCountry: Qatar",
        "Project: Doha Tower | Country: Qatar | Duration: 2 years",
    ],
)
def test_the_country_of_a_job_without_a_heading_is_not_theirs(job: str) -> None:
    assert v(parse_cv(f"{MALAYSIAN_PHONE}\n{job}\n").residenceCountry) == "MY"


def test_a_country_among_their_own_particulars_still_is() -> None:
    for particulars in (
        "Personal Particulars\nAddress: Block 5\nCity: Jeddah\nCountry: Saudi Arabia",
        "PERSONAL PARTICULARS & PREFERENCES\nGender: Male\nCountry: Saudi Arabia",
        "Contact Details\nCity | Jeddah\nCountry | Saudi Arabia",
        "Maklumat Peribadi\nCity: Jeddah\nCountry: Saudi Arabia\nPosition applied: Site Engineer",
    ):
        cv = f"Arif Rahman\narif@example.com{JOB}\n{particulars}\n"
        assert v(parse_cv(cv).residenceCountry) == "SA", particulars
        # The phone's own country comes first when the two differ.
        assert (
            v(parse_cv(cv.replace("@example.com", "@example.com | +60 12-345 6789")).residenceCountry) == "MY"
        )


@pytest.mark.parametrize(
    ("header", "code"),
    [
        ("Spouse Name : Mei Tan\nSpouse Nationality : Egyptian\nNationality : Malaysian", "MY"),
        ("Father's Nationality: Yemeni\nMother's Nationality: Malaysian\nNationality: Malaysian", "MY"),
        ("Father\u2019s Nationality: Indian\nNationality: Saudi", "SA"),
        ("Spouse Nationality: Egyptian | Nationality: Malaysian", "MY"),
        ("Spouse: Mei Tan (Nationality: Egyptian)\nNationality: Malaysian", "MY"),
        ("Next of Kin Nationality: Indian\nCitizenship: Kuwaiti", "KW"),
        ("Suami Warganegara: Mesir\nIsteri Kewarganegaraan: Indonesia\nKewarganegaraan: Malaysia", "MY"),
        ("Spouse Details\nName: Mei Tan\nNationality: Yemeni\n\nPersonal Details\nNationality: Saudi", "SA"),
        ("Kuala Lumpur\nSpouse Nationality : Egyptian", None),
        ("Kuala Lumpur\nWife's Citizenship | Indonesian", None),
        ("Kuala Lumpur\nHusband Nationality\nEgyptian", None),
        ("Family Particulars\nMei Tan\nNationality: Egyptian", None),
        # Theirs, beside a relative's name or a number of children.
        ("Father's Name: Rahman\nNationality: Yemeni", "YE"),
        ("Children: 2, Nationality: Yemeni", "YE"),
        ("Married, no children | Nationality: Yemeni", "YE"),
    ],
)
def test_a_relatives_nationality_is_not_theirs(header: str, code: str | None) -> None:
    assert v(read(header).nationality) == code


WAYS = (
    "Nationality | {}", "Nationality | : | {}", "Nationality : | {}", "NATIONALITY     {}", "Nationality\t{}",
    "Nationality\t:\t{}", "NATIONALITY\n{}", "Nationality :\n{}", "Citizenship | {} | Gender | Male",
    "Nationality | Date of Birth | Gender\n{} | 12 Mar 1990 | Male",
    "Date of Birth   Nationality   Gender\n12 Mar 1990   {}   Male",
    "Nationality\nDate of Birth\nGender\n{}\n12 Mar 1990\nMale", "Religion\nNationality\n{}",
)  # fmt: skip


@pytest.mark.parametrize("way", WAYS)
@pytest.mark.parametrize(
    ("said", "code"),
    [
        ("Saudi", "SA"),
        ("Kuwait", "KW"),
        ("India", "IN"),
        ("Malaysian", "MY"),
        ("Nigerian", "NG"),
        ("Singapore", "SG"),
    ],
)
def test_a_nationality_in_a_table_or_under_its_label_is_read_and_is_no_home(
    way: str, said: str, code: str
) -> None:
    text = f"Arif Rahman\nPhone | +60 12 345 6789\nEmail | arif@example.com\n{way.format(said)}{JOB}"
    p = parse_cv(text)
    assert v(p.nationality) == code
    assert v(p.residenceCountry) == "MY", "from the phone"
    assert p.location is None
    assert p.nationality is not None
    # As the server checks it: the CV's own words, whatever the spacing.
    assert " ".join(p.nationality.quote.split()) in " ".join(text.split())


@pytest.mark.parametrize(
    "header",
    [
        "Nationality: India, born 1990", "Place of Birth: Ipoh, Malaysia", "Birthplace | Penang, Malaysia",
        "Place of Birth\nKuala Lumpur, Malaysia", "Date / Place of Birth : 12 Mar 1990, Ipoh, Malaysia",
        "Tempat Lahir : Ipoh, Perak", "Country of Origin: India", "Nationality India, 34 years old",
    ],
)  # fmt: skip
def test_where_someone_comes_from_is_not_where_they_live(header: str) -> None:
    p = read(f"+65 9123 4567\n{header}")
    assert v(p.residenceCountry) == "SG"
    assert p.location is None


def test_an_address_beside_a_nationality_is_still_read() -> None:
    p = read("Address: No 5, Jalan Ipoh, 47300 Petaling Jaya, Selangor Nationality: Indian")
    assert (v(p.location), v(p.nationality), v(p.residenceCountry)) == (
        "Petaling Jaya, Selangor, Malaysia", "IN", "MY",
    )  # fmt: skip
    assert p.location is not None
    assert p.location.quote == "No 5, Jalan Ipoh, 47300 Petaling Jaya, Selangor"
    assert v(read("Nationality: Indian | Ipoh, Perak").location) == "Ipoh, Perak, Malaysia"
    assert v(read("Place of Birth: Penang Home Address: Ipoh, Perak").residenceCountry) == "MY"
    assert location(read_lines("Arif Rahman\nPlace of Birth: Penang\nKuala Lumpur, Malaysia")) is not None


def test_only_the_field_is_left_out_of_where_they_live() -> None:
    kept = "Promoted good citizenship Kenya trip"
    lines = read_lines(f"Arif Rahman\nNationality: Saudi | Ipoh, Perak\n{kept}")
    blanked = without_origins(lines)
    assert [len(x.text) for x in blanked] == [len(x.text) for x in lines]
    assert blanked[1].text.split() == ["Ipoh,", "Perak"]
    assert blanked[2].text == kept
