"""Where a candidate lives, read from Malaysian and Singaporean CV headers as
recruiters see them: a town and its state with no country, labelled and
multi-line addresses, and the town kept from a full address. Every name,
number and address here is invented."""

from __future__ import annotations

import pytest

from hiringplug_ai.parsing import parse_cv
from hiringplug_ai.parsing.location import _not_shouted, grounded, reads_as_place

from .test_parsing import assert_grounded, v

JOB = "WORK EXPERIENCE\nAccount Executive | Contoh Sdn Bhd | Jan 2021 \u2013 Present\n"


def _read(text: str) -> tuple[str | None, str | None]:
    """The location and residence country; the location kept by the server
    (its quote CV text, its value read from it: documents/place.go)."""
    p = parse_cv(text)
    assert_grounded(text, p)
    if p.location:
        assert grounded(p.location.value, p.location.quote), p.location
    return v(p.location), v(p.residenceCountry)


def test_a_town_and_its_state_without_a_country_is_the_location_with_its_country() -> None:
    # Was nothing: a header's place needed a country after it. The country is
    # added, as the owner asked: every location ends with its country.
    for place in (
        "Shah Alam, Selangor",
        "Cheras, Kuala Lumpur",
        "Seremban, Negeri Sembilan",
        "Kota Kinabalu, Sabah",
        "Kuala Terengganu, Terengganu",
        "Alor Setar, Kedah",
    ):
        want = f"{place}, Malaysia"
        for header in (f"{place} | 012-345 6702 | aisyah@example.com", f"{place}\n012-345 6702"):
            assert _read(f"NUR AISYAH BINTI MOHD ZAKI\n{header}\n{JOB}") == (want, "MY"), header


def test_an_address_without_a_country_ending_in_a_known_town_is_the_location() -> None:
    text = (
        "Ir. Mohd Azlan bin Ismail\nProject Manager (Civil & Structural)\n"
        "No. 8, Jalan Teluk Cempedak, 25050 Kuantan, Pahang\n019-876 5416 | azlan@example.com\n"
    )
    assert _read(text + JOB) == ("Kuantan, Pahang, Malaysia", "MY")


def test_an_address_longer_than_eighty_characters_is_read() -> None:
    address = "No. 5, Jalan Contoh 3/2, Taman Contoh, 43000 Kajang, Selangor Darul Ehsan, Malaysia"
    assert len(address) > 80
    text = f"SURESH A/L RAJENDRAN\n{address}\n016-321 4431 | suresh@example.com\n"
    assert _read(text + JOB) == ("Kajang, Selangor, Malaysia", "MY")


def test_the_town_is_kept_from_a_full_address() -> None:
    # Was the last two parts: "Perak, Malaysia", "#05-67, Singapore", "Federal Territory of ...".
    # Now the town, its state and its country, without units, postcodes or a state's title.
    for place, want, code in (
        ("Ipoh, Perak, Malaysia", "Ipoh, Perak, Malaysia", "MY"),
        ("Johor Bahru, Johor, Malaysia", "Johor Bahru, Johor, Malaysia", "MY"),
        ("Subang Jaya, Selangor, Malaysia", "Subang Jaya, Selangor, Malaysia", "MY"),
        ("Bangsar, Kuala Lumpur, Malaysia", "Bangsar, Kuala Lumpur, Malaysia", "MY"),
        ("Mont Kiara, Kuala Lumpur, Malaysia", "Mont Kiara, Kuala Lumpur, Malaysia", "MY"),
        ("Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia", "Kuala Lumpur, Malaysia", "MY"),
        ("No 3, Jalan Contoh, 50480 Wilayah Persekutuan Kuala Lumpur", "Kuala Lumpur, Malaysia", "MY"),
        ("No 7, Jalan Contoh, 30450 Ipoh, Perak Darul Ridzuan", "Ipoh, Perak, Malaysia", "MY"),
        ("Blk 123 Tampines Street 11, #05-67, Singapore 521123", "Tampines, Singapore", "SG"),
        ("Blk 456 Ang Mo Kio Ave 10, #12-34, Singapore 560456", "Ang Mo Kio, Singapore", "SG"),
        ("Singapore, Singapore", "Singapore", "SG"),
        ("Jurong West, Singapore", "Jurong West, Singapore", "SG"),
        # A town HyPlug does not know: the one after the postcode, not the state.
        ("No 7, Jalan Mawar, 81100 Kampung Contoh, Johor", "Kampung Contoh, Johor, Malaysia", "MY"),
    ):
        text = f"Rachel Ong Hui Xin\n{place}\nMobile: 8123 4513 | rachel@example.com\n{JOB}"
        assert _read(text) == (want, code), place


def test_labelled_addresses_are_read_whatever_the_label() -> None:
    address = "No 12, Jalan SS 2/24, 47300 Petaling Jaya, Selangor"
    for line in (
        f"Home Address: {address}",
        f"Current Address : {address}",
        f"Residential Address: {address}",
        f"Mailing Address: {address}",
        f"Permanent Address: {address}",
        f"Alamat Rumah: {address}",
        f"Address | : | {address}",  # a Word table's row
        f"Address\t:\t{address}",
    ):
        text = f"GOH BOON HOCK\n{line}\nHandphone: 014-882 3326\n{JOB}"
        assert _read(text) == ("Petaling Jaya, Selangor, Malaysia", "MY"), line


def test_based_in_needs_no_colon() -> None:
    assert _read(f"Tan Wei Ming (Jason)\nBased in Singapore\n+65 9123 4501\n{JOB}") == ("Singapore", "SG")
    text = f"Hannah Teo Li Ting\nUX Designer, based in Penang\nhannah@example.com | 012-433 2125\n{JOB}"
    assert _read(text) == ("Penang, Malaysia", "MY")
    # Not a sentence that happens to say so.
    summary = "Summary\nSales manager based in Singapore with 10 years in FMCG.\n"
    assert _read(f"Hannah Teo\nhannah@example.com | 012-433 2125\n{summary}{JOB}")[0] is None


def test_an_address_over_several_lines_is_read() -> None:
    for header in (
        "Address:\nNo 12, Jalan Contoh 3/4,\n47300 Petaling Jaya,\nSelangor\nPhone: 012-345 6789",
        "Address: No 12, Jalan Contoh 3/4,\n47300 Petaling Jaya, Selangor\nPhone: 012-345 6789",
    ):
        assert _read(f"Aina Rahman\n{header}\n{JOB}") == ("Petaling Jaya, Selangor, Malaysia", "MY"), header
    # No label: the line with the postcode and the town.
    text = "Nurul Izzah binti Ahmad\nA-12-3, Residensi Contoh, Jalan Klang Lama\n58000 Kuala Lumpur\n"
    assert _read(text + "nurul@example.com\n010-234 5617\n" + JOB) == ("Kuala Lumpur, Malaysia", "MY")


def test_a_town_alone_at_the_top_is_the_location() -> None:
    text = "YUSUF HAKIM BIN SALLEH\tNETWORK ENGINEER\nKuala Lumpur\t012-555 4545\tyusuf@example.com\n"
    assert _read(text + JOB) == ("Kuala Lumpur, Malaysia", "MY")


def test_a_place_after_a_sidebar_is_read() -> None:
    # A LinkedIn PDF puts its sidebar first: the place is past the eighth line.
    text = (
        "Contact\narjun@example.com\nwww.linkedin.com/in/arjun-sample (LinkedIn)\nTop Skills\nLogistics\n"
        "Lean\nLanguages\nEnglish\nTamil\nArjun Nair\nOperations Director at Kargo Sampel\n"
        "Petaling Jaya, Selangor, Malaysia\nSummary\nOperations leader.\nExperience\nKargo Sampel Sdn Bhd\n"
        "Operations Director\nApril 2021 - Present (3 years 9 months)\nShah Alam, Selangor, Malaysia\n"
    )
    assert _read(text) == ("Petaling Jaya, Selangor, Malaysia", "MY")


def test_lists_labels_jobs_and_referees_are_no_location() -> None:
    contacts = "aina@example.com | 012-345 6789"
    for part in (
        "Summary\nRegional sales covering Malaysia, Singapore and Thailand.",
        "Skills\nMarkets: Malaysia, Singapore",
        "Malaysia, Singapore, Indonesia",
        "Kuala Lumpur, Penang, Johor",  # branches
        "Contoh Sdn Bhd, Petaling Jaya, Selangor",
        "Universiti Malaya, Kuala Lumpur, Malaysia",
        "Preferred Location: Kuala Lumpur, Selangor",
        "Summary\nKuala Lumpur",  # a town alone, but not in the header
        "Location | Organisation | Role",  # a work table's header
        "References\nMr Lim Ah Kow\nAddress: 12, Jalan Contoh, 50450 Kuala Lumpur",
    ):
        assert _read(f"Aina Rahman\n{contacts}\n{part}\n")[0] is None, part
    job = "Experience\nSales Manager\nContoh Sdn Bhd\nLocation: Penang\n"
    job += "Address: Menara Contoh, 50450 Kuala Lumpur\n"
    assert _read(f"Aina Rahman\n{contacts}\n{job}2019 - Present\n")[0] is None


def test_the_country_added_is_only_the_one_the_place_belongs_to() -> None:
    for place, want, code in (
        ("Tampines", "Tampines, Singapore", "SG"),  # a town of Singapore alone
        ("Jakarta, Indonesia", "Jakarta, Indonesia", "ID"),  # written: as it is
        ("Pune, Maharashtra, India", "Pune, Maharashtra, India", "IN"),
        ("Singapore", "Singapore", "SG"),  # not "Singapore, Singapore"
    ):
        text = f"Rachel Ong\n{place}\nMobile: 8123 4513 | rachel@example.com\n{JOB}"
        assert _read(text)[0] == want, place
        assert _read(text)[1] in (code, "SG"), place  # her phone is Singapore's
    # A town HyPlug knows no country of keeps none, rather than a guess.
    text = f"Aina Rahman\nAddress: No 9, Jalan Contoh, 43650 Bandar Contoh\n{JOB}"
    assert _read(text)[0] == "Bandar Contoh"


def test_a_town_alone_has_its_country() -> None:
    for place, want in (
        ("Puchong", "Puchong, Malaysia"),
        ("Cheras", "Cheras, Malaysia"),
        ("Bedok Reservoir", "Bedok Reservoir, Singapore"),  # a Singapore town and its part
        ("No 3, Jalan Kenari, 47100 Puchong", "Puchong, Malaysia"),
    ):
        assert _read(f"Aina Rahman\n{place}\naina@example.com | 012-345 6789\n{JOB}")[0] == want, place


def test_no_country_is_added_to_an_address_abroad_nor_from_a_street_named_after_a_place() -> None:
    for place, want, code in (
        ("14 Woodlands Road, Leeds, United Kingdom", "Leeds, United Kingdom", "GB"),
        ("12 Marine Parade, Napier, New Zealand", "Napier, New Zealand", "NZ"),
        ("88 Jurong Street, Manchester M1 2AB, UK", "Manchester M1 2AB, UK", "GB"),
        ("3 Bedok Close, Perth WA 6000", "Perth WA", None),
        ("1 Malacca Street, Raffles Place", "Raffles Place", None),
    ):
        text = f"John Sample\nAddress: {place}\njohn@example.com\n{JOB}"
        assert _read(text)[0] == want, place
        assert code is None or _read(text)[1] == code, place


def test_an_address_abroad_keeps_its_town_before_its_country() -> None:
    for place, want in (
        ("25 Woodlands Avenue, Sydney NSW 2000, Australia", "Sydney NSW, Australia"),
        ("5 Clementi Road, Kowloon Tong, Hong Kong", "Kowloon Tong, Hong Kong"),
        ("Sydney, Australia", "Sydney, Australia"),
    ):
        assert _read(f"John Sample\nAddress: {place}\njohn@example.com\n{JOB}")[0] == want, place


def test_the_servers_check_allows_only_a_country_of_the_place() -> None:
    # The same rule as documents/place.go, which keeps the server's copy alike.
    assert grounded("Shah Alam, Selangor, Malaysia", "Shah Alam, Selangor")
    assert grounded("Kajang, Selangor, Malaysia", "43000 Kajang, Selangor Darul Ehsan, Malaysia")
    assert grounded("Tampines, Singapore", "Tampines")
    assert not grounded("Shah Alam, Selangor, Singapore", "Shah Alam, Selangor")
    assert not grounded("Pune, Maharashtra, India", "Pune, Maharashtra")
    assert not grounded("Selangor, Shah Alam", "Shah Alam, Selangor")
    assert not grounded("Malaysia", "Shah Alam, Selangor")
    # Never a country besides the one the quote names, nor from a street's name.
    assert not grounded("United Kingdom, Singapore", "14 Woodlands Road, Leeds, United Kingdom")
    assert not grounded("Napier, New Zealand, Singapore", "12 Marine Parade, Napier, New Zealand")
    assert not grounded("1 Malacca Street, Raffles Place, Malaysia", "1 Malacca Street, Raffles Place")
    assert not grounded("Kuala Lumpur, Malaysia", "Jalan Ipoh, Kuala Lumpur, Australia")


def test_an_address_on_one_line_without_commas_ends_in_its_town() -> None:
    # Was nothing: a header address with no commas, ending in its postcode and town (1.197.4).
    for address in (
        "NO: 12 JALAN CONTOH OFF JALAN BUNGA 50450 KUALA LUMPUR",
        "No 7 Jalan Contoh 3/2 Taman Contoh 47300 Petaling Jaya",
    ):
        town = "Kuala Lumpur" if "50450" in address else "Petaling Jaya"
        text = f"WILLOW TAN MEI LING\n{address}\nMobile: 012-3456789\nEmail: willow.tan@example.com\n{JOB}"
        assert _read(text)[0] == f"{town}, Malaysia", address


def test_a_town_in_capitals_reads_as_names_are_written() -> None:
    cv = f"John Sample\nAddress: 12 Jalan Contoh, 31400 IPOH, PERAK\njohn@example.com\n{JOB}"
    assert _read(cv)[0] == "Ipoh, Perak, Malaysia"


def test_capitals_read_word_by_word_keeping_two_letter_words() -> None:
    assert _not_shouted("WP KUALA LUMPUR, Malaysia") == "WP Kuala Lumpur, Malaysia"
    assert _not_shouted("KING'S LYNN, NSW") == "King's Lynn, NSW"
    assert _not_shouted("PETALING JAYA-SELANGOR") == "Petaling Jaya-Selangor"


_BULLET = "• Launched Northwind Pay in, the first corporate internet banking to use Malaysia's Digital ID"


@pytest.mark.parametrize(
    ("value", "ok"),
    [
        (
            "• Launched Northwind Pay in, the first corporate internet banking to use Malaysia's Digital ID",
            False,
        ),
        (
            "Launched Northwind Pay in, the first corporate internet banking to use Malaysia's Digital ID",
            False,
        ),
        (
            "LAUNCHED NORTHWIND PAY IN, THE FIRST CORPORATE INTERNET BANKING TO USE MALAYSIA'S DIGITAL ID",
            False,
        ),
        ("- Led a team of five in Kuala Lumpur", False),
        ("Willing to relocate to Singapore", False),
        ("dana.lim@example.com, Kuala Lumpur", False),
        ("Bandar Baru Bangi, Selangor, Malaysia", True),
        ("Taman Tun Dr Ismail, Kuala Lumpur", True),
        ("Trinidad and Tobago", True),
        ("Federal Territory of Labuan, Malaysia", True),
        ("No. 8, Jalan Teluk Cempedak, 25050 Kuantan, Pahang", True),
        ("No: 12 Jalan Contoh 50450 Kuala Lumpur", True),
        ("Lot 5, Jalan 1/2, off Jalan Klang Lama, 58000 Kuala Lumpur", True),
        ("KUALA LUMPUR, MALAYSIA", True),
        # A small word in a place's own name: one is a name, two are a sentence.
        ("Barrow-in-Furness, United Kingdom", True),
        ("Stoke-by-Nayland", True),
        ("Sankt Johann in Tirol, Austria", True),
        ("Stow on the Wold", True),
        ("Kuala Lumpur with my family", False),
    ],
)
def test_a_place_reads_as_one_and_a_line_of_work_history_does_not(value: str, ok: bool) -> None:
    # The same cases as the server's TestALineOfWorkHistoryIsNoPlace: keep the two alike.
    assert reads_as_place(value) is ok


def test_a_place_in_a_sentence_is_not_offered_so_the_ai_may_read_it() -> None:
    # The server refuses "Kuala Lumpur with my family, Malaysia"; offered, it
    # would keep the AI from being asked for the place (cv_ai.fill).
    p = parse_cv("DANA LIM\nLiving in Kuala Lumpur with my family\ndana@example.com\n" + JOB)
    assert p.location is None
