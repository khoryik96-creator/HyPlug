"""Which numbers of a CV are ways to reach someone: the candidate's own when the
AI missed it, a superior's, and codes that only look like one. Made-up people
and numbers only."""

from __future__ import annotations

import pytest

from hiringplug_ai import cvstudio
from hiringplug_ai import cvstudio_contacts as contacts
from hiringplug_ai.contact_details import Known
from hiringplug_ai.cvstudio_phone import phone_sure
from hiringplug_ai.phone_numbers import may_be_dates, number_of

from .test_cvstudio_contacts import DANA, JOBS, answer

KNOWN = Known.of(DANA)

# How CVs write a phone at the top, and the digits that must not be shown.
HEADERS = [
    "Mobile No: 9123 4567\ndana.lim@example.com",
    "Mobile Phone: 9123 4567\ndana.lim@example.com",
    "Mobile/WhatsApp: 9123 4567",
    "Mobile (SG): 9123 4567",
    "Contact Info: 9123 4567",
    "Tel No. (M) 9123 4567",
    "Telephone No. (Mobile): 9123 4567",
    "Contact No. (Mobile): 9123 4567",
    "Phone Number (WhatsApp): 98765 43210",
    "Mobile Phone 9123 4567",
    "Dana Lim 9123 4567 dana.lim@example.com",
    "Dana Lim, Bengaluru, India - 98765 43210 - dana.lim@example.com",
    "Blk 123 Contoh Avenue 3 Singapore 9123 4567",
    "\U0001f4de 9123 4567",
    "WhatsApp/WeChat ID: 012-345 6789",
    "+65 (HP) 9123 4567",
    "\u624b\u673a\u53f7\u7801\uff1a138 0013 8000",
    "\u8054\u7cfb\u65b9\u5f0f: 13800138000",
]


@pytest.mark.parametrize("header", HEADERS)
def test_a_phone_the_ai_missed_is_known_and_taken_out(header: str) -> None:
    line = header.splitlines()[0]
    source = f"DANA LIM\n{header}\n\n{JOBS}\nAdditional Information\n{line}\nOwn transport"
    parsed = answer()
    parsed["skills"] = [{"category": "Other", "items": f"{line} | Own transport"}]
    cv = cvstudio.after_parse(parsed, source, correct_language=False)["data"]
    assert number_of(cv["candidate"]["phone"]) is not None, cv["candidate"]
    shown = str({k: v for k, v in contacts.swept(cv, source).items() if k != "candidate"})
    assert "Own transport" in shown
    assert not any(end in shown for end in ("4567", "3210", "6789", "8000"))


@pytest.mark.parametrize(
    "work",
    [
        "Managed a budget of RM 50 000 000 for the plant.",
        "Processed 81234567 records for the bank.",
        "Forklift licence no. 8471 3012",
        "Paid out USD 85 000 000 in claims.",
        "Trained on 3000 5000 kVA units.",
    ],
)
def test_a_figure_of_the_work_is_not_the_candidates_phone(work: str) -> None:
    source = f"DANA LIM\ndana.lim@example.com\n\n{JOBS}\n\u2022 {work}"
    parsed = answer()
    parsed["work_experiences"][1]["roles"][0]["bullets"].append(work)
    cv = contacts.swept(cvstudio.after_parse(parsed, source, correct_language=False)["data"], source)
    assert cv["candidate"]["phone"] == ""
    assert work in str(cv["work_experiences"])


@pytest.mark.parametrize(
    "text",
    [
        "Won tender 0145678902 for the port.",
        "Contract no. 0145678902 with the utility.",
        "Job no 0145678902 closed on time.",
        "Purchase requisition 0145678902 raised in SAP for the plant.",
        "Part no 03-7890-1234 and barcode 0812345678 checked.",
        "Mobile: 5000-6010 users",
        "Managed WeChat ID: contohshop; 5000 fans.",
        "Set up Telegram: @contohshop, 5000 members.",
        "Ran the shop's WeChat ID: ContohShop.",
        "Telegram: bot_api, SQL",
    ],
)
def test_codes_counts_and_a_shops_pages_stay(text: str) -> None:
    assert contacts.out_of(text, KNOWN) == text


@pytest.mark.parametrize(
    ("text", "left"),
    [
        ("WhatsApp/WeChat ID: 019-876 5432", ""),
        ("Whatsapp ID: 019-876 5432", ""),
        ("Viber ID: 0998 765 4321", ""),
        ("WeChat: sunny_day, WhatsApp: 019-8765432", ""),
        ("Telegram: sunny_day (preferred), own transport", "(preferred), own transport"),
        ("Supervisor: Jose Santos 0917-7654321", "Supervisor: Jose Santos"),
        ("Supervisor: Jose Santos (0917) 765-4321", "Supervisor: Jose Santos"),
        ("Atasan: Budi Santoso (0812-3456-7890)", "Atasan: Budi Santoso"),
        ("Referee: Ahmad, Manager (012-876 5432)", "Referee: Ahmad, Manager"),
        ("Reporting to Mr Tan, Head of Project (012-876 5432)", "Reporting to Mr Tan, Head of Project"),
        ("Superior: Mr Po 012-876 5432", "Superior: Mr Po"),
        ("Contoh Logistik Sdn Bhd (012345-6789)", "Contoh Logistik Sdn Bhd"),
        ("Ms Siti, Account 03-7876 5432", "Ms Siti, Account"),
    ],
)
def test_a_number_beside_a_name_or_a_messenger_goes(text: str, left: str) -> None:
    assert contacts.out_of(text, KNOWN) == left


@pytest.mark.parametrize(
    "cell",
    [
        "Contoh Logistik Ltd (31234567)",
        "Contoh Logistik Ltd (Reg No. 31234567)",
        "Senior Engineer (Job ID 98765432)",
        "Senior Engineer, Project 81234567",
        "Contoh Logistik Sdn Bhd (201801012345)",
    ],
)
def test_a_number_that_belongs_to_a_company_or_a_role_stays(cell: str) -> None:
    assert contacts._without_superior(cell) == cell


def test_a_number_written_with_its_label_inside_is_a_number() -> None:
    assert number_of("+65 (HP) 9123 4567") == ("91234567", False)
    assert number_of("+60 (M) 12-345 6789") == ("123456789", True)
    assert number_of("Mar 2019 to Jun 2021 (2 years)") is None


@pytest.mark.parametrize(
    "number",
    [
        "9123-4567", "6516 to 2046", "012-345 6789", "0123456789", "03-8090 7060", "0812-0315-0712",
        "02-2562-2564", "138-0013-8000", "98765 43210", "+60 12-345 6789", "0917 123 4567",
        "12-3A, Jalan Ampang", "",
    ],
)  # fmt: skip
def test_a_number_is_not_read_as_a_jobs_dates(number: str) -> None:
    assert not may_be_dates(number)


@pytest.mark.parametrize(
    "text",
    [
        "CIDB Green Card No: 0120190101-WP012345",
        "Grade G7 contractor (CIDB 0120010103-JH050112)",
        "Kad Hijau CIDB 0120190101",
        "CIDB (0120190101)",
        "No. Pendaftaran 0123456780",
        "No. Pendaftaran Syarikat: 0123456780",
        "No. lesen 0123456780",
        "Lesen kompetensi 0123456780",
        "Sijil 0123456780",
        "Permit No 09171234567",
        "No. Polis 0123456780",
        "No. Akaun Bank 0123456780",
        "No. Siri 08987654321",
        "Certificate of Competency 0123456780",
        "Safety Passport No 0123456780",
        "Employer EPF No 0123456780",
        "Booking No. 0123456780",
        "Projek 0123456780",
        "LHDN ref SG 01234567890",
        "ref SG 91234567",
        "0123456780-X registered with SSM",
    ],
)
def test_a_registrations_or_a_cards_number_is_no_phone(text: str) -> None:
    assert contacts.out_of(text, KNOWN) == text
    cv = answer(phone="0120190101", email="dana.lim@example.com")  # CV Studio took a CV's first long number
    cv["certifications"] = [text]
    assert contacts.swept(phone_sure(cv, DANA), identity=DANA)["certifications"] == [text]


@pytest.mark.parametrize(
    "text",
    [
        "Tel No 0198765432", "No. tel 0198765432", "No. Telefon Bimbit: 0198765432", "H/P No 0198765432",
        "No. H/P 0198765432", "Mobile No. 0198765432", "Contact No 0198765432", "Contact No. (0198765432)",
        "WhatsApp No. 0198765432", "Office No. 0198765432", "Emergency Contact No. 0198765432",
        "Tel No. Rumah 0198765432", "No. untuk dihubungi 0198765432", "No: 0198765432", "0198765432-HP",
        "0198765432-dl88@example.com", "Siti, Account Manager 0198765432",
        "Ali, Registration Officer 0198765432",
        "Licence D, 0198765432", "Card holder, call 0198765432", "Just say no to Ali 0198765432",
        "Dana Lim | 0198765432", "+60198765432-A1",
    ],
)  # fmt: skip
def test_a_phones_own_words_beside_it_keep_it_a_phone(text: str) -> None:
    assert "98765432" not in contacts.out_of(text, KNOWN)


def test_a_card_number_of_a_cv_without_a_phone_is_not_the_candidates() -> None:
    work = "CIDB Green Card 0120190101-WP012345"
    source = f"DANA LIM\ndana.lim@example.com\n{work}\n\n{JOBS}"
    parsed = answer()
    parsed["certifications"] = [work]
    cv = contacts.swept(cvstudio.after_parse(parsed, source, correct_language=False)["data"], source)
    assert cv["candidate"]["phone"] == ""
    assert cv["certifications"] == [work]
