"""Every country in a CV's own fields (Nationality, Country, an address's
end), and none out of a sentence or a name."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from hiringplug_ai.contracts import SourcedText
from hiringplug_ai.parsing import parse_cv
from hiringplug_ai.parsing.countries import ALSO_CALLED, NAMES, PEOPLES, country_named, nationality_named

ROOT = Path(__file__).resolve().parents[2]
JOB = (
    "\n\nWork Experience\nSite Engineer\nContoh Logistik\nJan 2019 - Present\n"
    "- Built roads in Jordan and Chad\n"
)


def value(found: SourcedText | None) -> str | None:
    return found.value if found else None


def nationality(header: str) -> str | None:
    return value(parse_cv(f"Arif Rahman\n{header}{JOB}").nationality)


def lives(header: str) -> str | None:
    return value(parse_cv(f"Arif Rahman\n{header}{JOB}").residenceCountry)


def table(path: str, start: str, end: str) -> dict[str, str]:
    block = (ROOT / path).read_text(encoding="utf-8").split(start, 1)[1].split(end, 1)[0]
    return dict(re.findall(r'"?\b([A-Z]{2})"?: "([^"]+)"', block))


def test_the_reader_knows_the_countries_the_server_and_the_web_know() -> None:
    server = "backend/internal/platform/country/country.go"
    assert table(server, "var names = map[string]string{", "\n}") == NAMES
    assert table(server, "var alsoCalled = map[string]string{", "\n}") == ALSO_CALLED
    assert (
        table("web/src/components/countryNames.ts", "PEOPLES: Record<string, string> = {", "\n}") == PEOPLES
    )
    for code, name in NAMES.items():
        assert country_named(name) == code


@pytest.mark.parametrize(
    ("said", "code"),
    [
        ("Saudi", "SA"), ("Saudi Arabian", "SA"), ("Emirati", "AE"), ("Kuwaiti", "KW"), ("Omani", "OM"),
        ("Bahraini", "BH"), ("Qatari", "QA"), ("Egyptian", "EG"), ("Jordanian", "JO"), ("Lebanese", "LB"),
        ("Turkish", "TR"), ("Türkiye", "TR"), ("South African", "ZA"), ("Nigerian", "NG"), ("Nigerien", "NE"),
        ("Kenyan", "KE"), ("German", "DE"), ("Canadian", "CA"), ("Sudanese", "SD"), ("Kazakh", "KZ"),
        ("Jordan", "JO"), ("Georgian", "GE"), ("UK", "GB"), ("UAE", "AE"), ("Republic of Korea", "KR"),
        ("Saudi (Arab)", "SA"), ("Egyptian national", "EG"),
        # As before.
        ("Malaysian", "MY"), ("Singaporean", "SG"), ("Malaysian (Bumiputera)", "MY"), ("Filipino", "PH"),
    ],
)  # fmt: skip
def test_a_nationality_field_knows_every_nationality(said: str, code: str) -> None:
    assert nationality(f"Nationality: {said}") == code
    assert nationality(f"Citizenship: {said} | DOB: 12 Mar 1990") == code
    assert nationality(f"arif@example.com | Nationality: {said}") == code


def test_a_nationality_is_quoted_with_its_label() -> None:
    p = parse_cv(f"Arif Rahman\nNationality : Kuwaiti   Race : Arab{JOB}")
    assert p.nationality is not None
    assert (p.nationality.value, p.nationality.quote) == ("KW", "Nationality : Kuwaiti")


@pytest.mark.parametrize(
    "header",
    [
        "Nationality: Non-Saudi", "Nationality: Kuwait resident", "Citizenship: Canada PR",
        "Nationality: Arab", "Nationality: Dominican",  # of the Dominican Republic, or of Dominica
        "Nationality: Singapore PR", "Citizenship Georgia programme", "Promoted good citizenship Kenya trip",
        "Friend of Jordan Chad, Georgia",
    ],
)  # fmt: skip
def test_what_states_no_nationality_gives_none(header: str) -> None:
    assert nationality(header) is None


@pytest.mark.parametrize(
    ("header", "code"),
    [
        ("Country of residence: Kuwait", "KW"),
        ("Current Country: Saudi Arabia", "SA"),
        ("Country of Residence: Jordan\nMobile: +60 12-345 6789", "JO"),
        ("City: Jeddah\nCountry: Saudi Arabia", "SA"),
        ("City: Doha | Country: Qatar", "QA"),
        ("Country: Türkiye", "TR"),
        ("Address: Amman, Jordan", "JO"),
        ("Address: Plot 5, Kampala, Uganda\n+60 12-345 6789", "UG"),
        ("Address: 12 Penang Road, Muscat, Oman", "OM"),
        ("Current Location: Algiers, Algeria", "DZ"),
        ("Plot 5, Airport Road, Entebbe, Uganda", "UG"),
        # As before.
        ("Address: 12 King Fahd Road, Riyadh, Saudi Arabia", "SA"),
        ("Address: Singapore, Malaysia", "SG"),
        ("Address: No 5, Jalan Ipoh, Kuala Lumpur", "MY"),
    ],
)
def test_a_country_field_or_an_addresss_end_says_where_they_live(header: str, code: str) -> None:
    assert lives(header) == code


@pytest.mark.parametrize(
    "header",
    [
        "Address: 5 Peachtree Street, Atlanta, Georgia",  # a US state
        "Smith, Kenya",  # a name, or a town: no label says
        "Managed sites in Kuwait, Lebanon",
        "Father's name: Israel Jordan",
        "Lebanon",
    ],
)
def test_no_country_out_of_a_name_or_a_sentence(header: str) -> None:
    assert lives(header) is None


@pytest.mark.parametrize(
    "name", ["Kenya Jordan", "Chad Turkey", "Georgia Mali", "Israel Guinea", "Jersey Cuba"]
)
def test_a_name_that_is_a_countrys_is_a_name(name: str) -> None:
    p = parse_cv(f"{name}\n{name.partition(' ')[0].lower()}@example.com\n012-345 6789\nIpoh, Perak{JOB}")
    assert value(p.fullName) == name
    assert p.nationality is None
    assert value(p.residenceCountry) == "MY"


def test_a_projects_or_a_referees_country_is_not_theirs() -> None:
    p = parse_cv(
        "Arif Rahman\nKuala Lumpur\n\nProjects\nProject: Doha Tower\nCountry: Qatar\nRole: Engineer\n\n"
        "References\nMei Tan\nEmail: mei@example.com\nCountry: Kenya\n"
    )
    assert value(p.residenceCountry) == "MY"


def test_living_somewhere_is_not_being_its_citizen() -> None:
    """ "City: Jeddah", "Country: Saudi Arabia": many who live there are not Saudi."""
    p = parse_cv(f"Arif Rahman\nCity: Jeddah\nCountry: Saudi Arabia{JOB}")
    assert p.nationality is None
    home = parse_cv(
        f"Arif Rahman\nJalan Ipoh, Kuala Lumpur, Malaysia\nCountry: Malaysia\n+60 12-345 6789{JOB}"
    )
    assert value(home.nationality) == "MY", "as before, from the address"


def test_the_nationality_a_field_starts_with() -> None:
    assert nationality_named("South African (Zulu)") == "ZA"
    assert nationality_named("Kuwaiti and more") == "KW"
    assert nationality_named("Kuwaiti and more", whole=True) is None
    assert nationality_named("Atlantean") is None
    assert country_named("SA") is None, "a code is not a name"
