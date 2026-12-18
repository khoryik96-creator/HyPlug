"""A CV header in two columns, the name on the left and the contact details on
the right, can come out of a PDF with a place on the name's line ("DANA LIM
Kuala Lumpur, Malaysia"): the name is read without the place, and where they
live without the name. Every name, number and address here is invented."""

from __future__ import annotations

import pytest

from hiringplug_ai.parsing import parse_cv

from .test_parsing import assert_grounded, v

TWO_COLUMNS = """+60 12 000 0001
dana.lim@example.com
DANA LIM Kuala Lumpur, Malaysia
; https://example.com/dana
CHIEF TECHNOLOGY OFFICER https://www.linkedin.com/in/dana-lim-0001
BUILDING FUTURE-READY TEAMS
SUMMARY
Technology executive with 20 years in banking and insurance.
"""


def test_a_place_on_the_names_line_is_never_part_of_the_name() -> None:
    p = parse_cv(TWO_COLUMNS)
    assert v(p.fullName) == "Dana Lim"
    assert v(p.location) == "Kuala Lumpur, Malaysia", "where they live, without the name"
    assert_grounded(TWO_COLUMNS, p)


@pytest.mark.parametrize(
    ("line", "email", "name"),
    [
        # Capitals for the name, ordinary letters for the place.
        ("DANA LIM Kuala Lumpur, Malaysia", "contact@example.com", "Dana Lim"),
        ("DANA LIM Penang", "contact@example.com", "Dana Lim"),
        ("AINA YUSOF BINTI AHMAD Petaling Jaya, Selangor", "contact@example.com", "Aina Yusof Binti Ahmad"),
        # The email backs the name and not the place.
        ("Dana Lim Kuala Lumpur, Malaysia", "dana.lim@example.com", "Dana Lim"),
        ("Farah Aziz Johor Bahru", "farah.aziz@example.com", "Farah Aziz"),
        # A name ending in a town's words stays whole, a place after it or not.
        ("ARIF SHAH ALAM Petaling Jaya", "contact@example.com", "Arif Shah Alam"),
        ("ARIF SHAH ALAM", "contact@example.com", "Arif Shah Alam"),
        ("Arif Shah Alam", "contact@example.com", "Arif Shah Alam"),
        ("Arif Shah Alam", "arif.shahalam@example.com", "Arif Shah Alam"),
        ("Arif Shah Alam, Selangor", "arif.shahalam@example.com", "Arif Shah Alam"),
    ],
)
def test_the_name_is_read_without_a_place_beside_it(line: str, email: str, name: str) -> None:
    text = f"{line}\n{email}\n+60 12 000 0001\nSUMMARY\nAccountant with ten years in audit.\n"
    p = parse_cv(text)
    assert v(p.fullName) == name
    assert_grounded(text, p)


@pytest.mark.parametrize(
    "line",
    [
        "Bandar Baru Bangi, Selangor, Malaysia",
        "Taman Tun Dr Ismail, Kuala Lumpur, Malaysia",
        "No. 8, Jalan Contoh, 47300 Petaling Jaya, Selangor",
    ],
)
def test_a_places_own_words_are_never_taken_for_a_name_beside_it(line: str) -> None:
    text = f"DANA LIM\ndana.lim@example.com\n{line}\nSUMMARY\nAccountant with ten years in audit.\n"
    p = parse_cv(text)
    assert v(p.fullName) == "Dana Lim"
    place = v(p.location)
    assert place is not None
    assert place.split(",")[0] in line, "the place as it starts, nothing left out"
    assert_grounded(text, p)
