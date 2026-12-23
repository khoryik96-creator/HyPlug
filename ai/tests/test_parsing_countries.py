"""Every country in a CV's own fields (Nationality, Country, an address's
end), and none out of a sentence or a name."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from hiringplug_ai.contracts import SourcedText
from hiringplug_ai.parsing import parse_cv
from hiringplug_ai.parsing.calling import CALLING, SHARED, calling_countries
from hiringplug_ai.parsing.countries import ALSO_CALLED, NAMES, PEOPLES, country_named, nationality_named

ROOT = Path(__file__).resolve().parents[2]
JOB = (
    "\n\nWork Experience\nSite Engineer\nContoh Logistik\nJan 2019 - Present\n"
    "- Built roads in Jordan and Chad\n"
)
AT_HOME = "\n\nWork Experience\nSite Engineer\nContoh Logistik, Malaysia\nJan 2019 - Present\n- Built roads\n"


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
    for header in (
        "City: Jeddah\nCountry: Saudi Arabia",
        "12 King Fahd Road, Riyadh, Saudi Arabia\n+966 50 123 4567",
        "Dubai, UAE | +971 50 123 4567",
    ):
        p = parse_cv(f"Arif Rahman\n{header}{AT_HOME.replace('Malaysia', 'Saudi Arabia')}")
        assert p.nationality is None, header
    mine = "Arif Rahman\nJalan Ipoh, Kuala Lumpur, Malaysia\nCountry: Malaysia\n+60 12-345 6789"
    assert value(parse_cv(mine + AT_HOME).nationality) == "MY", "as before, from the address"
    assert parse_cv(mine + JOB).nationality is None, "worked in Jordan and Chad"


@pytest.mark.parametrize(
    "country",
    [
        "Yemen", "Iraq", "Iran", "Sudan", "Syria", "Jordan", "Libya", "Lebanon", "Morocco", "Afghanistan",
        "Kazakhstan", "Uzbekistan", "Ukraine", "Romania", "Greece", "Türkiye", "Ivory Coast",
        "Trinidad & Tobago", "Côte d\u2019Ivoire", "Kyrgyz Republic", "PRC",
    ],
)  # fmt: skip
def test_a_country_named_anywhere_else_stops_the_guess(country: str) -> None:
    """Studied in Yemen, lives in Kuala Lumpur: not said to be Malaysian."""
    mine = f"Arif Rahman\nNo 5, Jalan Ipoh, Kuala Lumpur, Malaysia\n+60 12-345 6789{AT_HOME}"
    assert value(parse_cv(mine).nationality) == "MY"
    studied = f"{mine}\nEducation\nDegree in Engineering\nContoh University, {country}\n2010 - 2014\n"
    p = parse_cv(studied)
    assert p.nationality is None
    assert value(p.residenceCountry) == "MY"


@pytest.mark.parametrize(
    "line",
    [
        "Address: 12 Holland Drive, Singapore", "Showroom on Holland Road", "Lunch at Holland Village",
        "Contact us today", "Kept a guinea pig shelter", "St. Helena Secondary School", "Jalan Jordan 5",
    ],
)  # fmt: skip
def test_a_word_or_a_street_that_is_no_country_does_not_stop_it(line: str) -> None:
    mine = f"Dana Lim\nBlk 5, Tampines Street 11, Singapore 521005\n+65 9123 4567\n{line}"
    assert value(parse_cv(mine + AT_HOME.replace("Malaysia", "Singapore")).nationality) == "SG", line


@pytest.mark.parametrize(
    ("header", "code"),
    [
        ("Amman, Jordan | +962 7 9123 4567", "JO"),
        ("arif@example.com | Nairobi, Kenya | +254 712 345678", "KE"),
        ("Cairo, Egypt\n+20 10 1234 5678", "EG"),
        ("Beirut, Lebanon   +961 3 123 456", "LB"),
        ("Kuwait City, Kuwait", "KW"),
        ("Kuwait City, Kuwait | +965 5123 4567", "KW"),
        # The phone number alone.
        ("+966 50 123 4567", "SA"),
        ("Mobile: +974 5512 3456", "QA"),
        ("+965 5123 4567", "KW"),
        ("+94 77 123 4567", "LK"),
        ("+973 3612 3456", "BH"),
        # A code of several countries says none, but is each's.
        ("+1 416 555 0123", None),
        ("+7 701 123 4567", None),
        ("Almaty, Kazakhstan | +7 701 123 4567", "KZ"),
        ("Kingston, Jamaica | +1 876 555 0123", "JM"),
        # A name, or somewhere else than the phone's country: the phone's.
        ("Smith, Kenya\n+60 12-345 6789", "MY"),
        ("Open to relocating to Amman, Jordan\n+60 12-345 6789", "MY"),
    ],
)
def test_the_headers_city_and_country_and_every_calling_code(header: str, code: str | None) -> None:
    assert lives(header) == code


def test_every_calling_code_is_a_countrys_and_none_starts_another() -> None:
    codes = [*CALLING, *SHARED]
    assert not [(a, b) for a in codes for b in codes if a != b and b.startswith(a)]
    assert {*CALLING.values()}.union(*SHARED.values()) <= NAMES.keys()
    assert calling_countries("+966501234567") == {"SA"}
    assert calling_countries("(+60) 12-345 6789") == {"MY"}
    assert calling_countries("012-345 6789") == calling_countries("966 50 123 4567") == frozenset()


def test_the_nationality_a_field_starts_with() -> None:
    assert nationality_named("South African (Zulu)") == "ZA"
    assert nationality_named("Kuwaiti and more") == "KW"
    assert nationality_named("Kuwaiti and more", whole=True) is None
    assert nationality_named("Atlantean") is None
    assert country_named("SA") is None, "a code is not a name"
