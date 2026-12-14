"""Jobs written as labelled blocks, as many Malaysian CVs write them: the
employer's name, its address and phone, then "Position:" and "Duration of
Employment:". Every name, address and number here is invented; the layout
copies a real CV whose employers were read as its phone and address lines.
"""

from __future__ import annotations

from hiringplug_ai.parsing import parse_cv
from hiringplug_ai.parsing.dates import find_range
from hiringplug_ai.parsing.job_blocks import is_address, is_contact
from hiringplug_ai.parsing.layout import read_lines

from .test_parsing import assert_grounded, jobs

CV = """DANIEL RAJ A/L KUMAR
No 8, Jalan Contoh 3/2, Taman Contoh, 43000 Kajang, Selangor
Mobile- +6-012000 0007, Email-daniel.raj@example.com
Area of Expertise: SAP finance and logistics, project management and business analysis.
Current Employer and Job Scopes
ACME FOODS SDN BHD
Lot 12, Jalan Contoh, Taman Industri Contoh
PO Box 1, 42000 Port Klang, Tel: +60-3-1234 5678
Position: Senior Manager, SAP
Duration of Employment: 10 Years (October 15, 2014, to Present)
Work Scope/ Responsibilities:
• Managing new processes and enhancements in SAP S/4 Hana and e-invoicing.
• Work as a system administrator, maintain system security, user control, and authorization.
Previous Employers:
• PT. CONTOH MINYAK NUSANTARA
Jl. Raya Contoh, KM8.5, Medan (20111), Sumatera Utara-Indonesia
Telp: 0778-123456, Fax. 0778-123457
Position: SAP Manager
Duration: May 2012 to September 2014
Work Scope/ Responsibilities:
• Migrated the old contract system to the new one.
• SAMPEL EXPRESS, SINGAPORE
2 Contoh Drive, Singapore 500001, Phone: +65 6000 0001
Sampel Management Consultants Pte Ltd
10 Contoh Drive, #12-01 Suite 5, Contoh Park, Singapore (100001),
Phone: 65 6000 0002
Position: Senior SAP FICO Consultant
Duration: February 2010 \u2013 April 2012
Work Scope/ Responsibilities:
• Rolled SAP out to the client's offices in the region.
• CONTOH TELCO BERHAD, MALAYSIA
Level 9, Menara Contoh, 8 Jalan Contoh Raya, 50000 Kuala Lumpur, Malaysia
Phone: +603 2000 0003
Position: SAP FICO Consultant
Duration: June 2007 \u2013 January 2010
Work Scope/ Responsibilities:
• Worked as an integration consultant between FICO and MM.
• CONTOH NET LIMITED (Previously known as Sampel Telecom International Ltd)
12 Contoh Avenue, Chattogram, Bangladesh, Phone:880 2000 0004
Position: SAP/ERP System Analyst
Duration of Employment: August 2003 to May 2007
Work Scope/ Responsibilities:
• Key member in the SAP implementation for finance.
Summary of Experiences:
• 20 years of experience as an SAP consultant, business analyst and project manager.
Academics
• MBA (Finance) from Universiti Contoh, Kuala Lumpur, Malaysia
Certifications
• SAP FI Certified Associate
Achievement:
• One of the highest KPI achievers in ACME FOODS SDN BHD for 8 consecutive years from 2015 \
until 2023 under several line managers.
Personal Details:
Mobile : +6 012000 0007
Email : daniel.raj@example.com
Date of Birth : 1st January 1980
Referee:
Tan Mei Ling
Vice President
Sampel Systems Sdn Bhd
Block 1, Contoh Park, 47800 Petaling Jaya, Selangor
HP: +6012 000 0008
mei.ling@example.com
"""

JOBS = [
    ("Senior Manager, SAP", "ACME FOODS SDN BHD", "2014-10", None, True),
    ("SAP Manager", "PT. CONTOH MINYAK NUSANTARA", "2012-05", "2014-09", False),
    # A consultant placed at a client: the employer is the consultancy, nearest the role.
    ("Senior SAP FICO Consultant", "Sampel Management Consultants Pte Ltd", "2010-02", "2012-04", False),
    ("SAP FICO Consultant", "CONTOH TELCO BERHAD", "2007-06", "2010-01", False),
    ("SAP/ERP System Analyst", "CONTOH NET LIMITED", "2003-08", "2007-05", False),
]


def test_each_job_has_the_employer_at_the_top_of_its_block_and_its_position() -> None:
    p = parse_cv(CV)
    assert_grounded(CV, p)
    assert jobs(p) == JOBS, "never an address, a phone or the dates' label for the employer"


def test_the_current_job_is_dated_day_comma_year_comma_to_present() -> None:
    dates = find_range("Duration of Employment: 10 Years (October 15, 2014, to Present)")
    assert dates is not None
    assert (dates.quote, dates.start, dates.end, dates.current) == (
        "October 15, 2014, to Present",
        "2014-10",
        None,
        True,
    )


def test_the_dates_label_is_never_a_title_or_an_employer() -> None:
    text = (
        "NUR AINA BINTI KAMAL\nWORK EXPERIENCE\n"
        "Senior Accountant\nDuration of Employment: Jan 2019 - Present\n"
        "Accounts Clerk\nTenure: Mar 2015 - Dec 2018\n"
    )
    assert [(t, c) for t, c, *_ in jobs(parse_cv(text))] == [
        ("Senior Accountant", None),
        ("Accounts Clerk", None),
    ]


def test_an_employers_address_and_phone_are_passed_over_for_its_name_and_the_title() -> None:
    text = (
        "NUR AINA BINTI KAMAL\nWORK EXPERIENCE\nSenior Accountant\nContoh Berhad\n"
        "Level 9, Menara Contoh, 8 Jalan Contoh Raya, 50000 Kuala Lumpur\n"
        "Tel: 03-2000 0003\nJan 2019 - Present\n"
    )
    assert jobs(parse_cv(text)) == [("Senior Accountant", "Contoh Berhad", "2019-01", None, True)]


def test_without_an_address_or_phone_the_line_above_a_position_is_no_block_employer() -> None:
    """The previous job's last duty above "Position:" is not an employer's name."""
    text = (
        "NUR AINA BINTI KAMAL\nWORK EXPERIENCE\nContoh Sdn Bhd\nPosition: Accountant\n"
        "Duration: Jan 2019 - Present\nResponsibilities:\n• Prepared the monthly accounts for Sampel Bhd\n"
        "Position: Accounts Clerk\nDuration: Jan 2015 - Dec 2018\n"
    )
    assert [(t, c) for t, c, *_ in jobs(parse_cv(text))] == [
        ("Accountant", "Contoh Sdn Bhd"),
        ("Accounts Clerk", None),
    ]


def test_a_date_range_inside_an_achievement_is_not_a_job() -> None:
    """With no work-history heading every dated line could be a job: not one
    in the middle of a long sentence, with personal details below it."""
    text = (
        "NUR AINA BINTI KAMAL\n"
        "Senior Accountant | Contoh Berhad | Jan 2021 - Present\n"
        "Accountant | Sampel Sdn Bhd | Jan 2015 - Dec 2020\n"
        "Achievement:\n"
        "• One of the highest KPI achievers in Contoh Berhad for 4 consecutive years from 2021 until 2024 "
        "under several line managers.\n"
        "Personal Details:\nDate of Birth : 1st January 1990\nNationality : Malaysian\n"
    )
    assert jobs(parse_cv(text)) == [
        ("Senior Accountant", "Contoh Berhad", "2021-01", None, True),
        ("Accountant", "Sampel Sdn Bhd", "2015-01", "2020-12", False),
    ]


def test_headings_over_employers_achievements_and_referees() -> None:
    lines = read_lines(
        "Current Employer and Job Scopes\nACME FOODS SDN BHD\nPrevious Employers:\n• CONTOH BERHAD\n"
        "Achievement:\n• Top seller\nReferee:\nTan Mei Ling\nCurrent Employer: Contoh Berhad\n"
    )
    assert [(x.text, x.section) for x in lines if x.heading] == [
        ("Current Employer and Job Scopes", "experience"),
        ("Previous Employers:", "experience"),
        ("Achievement:", "other"),
        ("Referee:", "other"),
    ]
    assert lines[-1].text == "Current Employer: Contoh Berhad", "a detail on its own line, not a heading"


def test_phones_faxes_emails_and_addresses_are_never_a_title_or_an_employer() -> None:
    for line in (
        "PO Box 1, 42000 Port Klang, Tel: +60-3-1234 5678",
        "Telp: 0778-123456, Fax. 0778-123457",
        "Phone:880 2000 0004",
        "Mobile : +6 012000 0007",
        "HP: +6012 000 0008",
        "Email : daniel.raj@example.com",
        "mei.ling@example.com",
    ):
        assert is_contact(line), line
    for line in (
        "Lot 12, Jalan Contoh, Taman Industri Contoh",
        "Jl. Raya Contoh, KM8.5, Medan (20111), Sumatera Utara-Indonesia",
        "10 Contoh Drive, #12-01 Suite 5, Contoh Park, Singapore (100001),",
        "Level 9, Menara Contoh, 8 Jalan Contoh Raya, 50000 Kuala Lumpur, Malaysia",
    ):
        assert is_address(line), line
    for line in (
        "Level 2 Support Engineer, Kuala Lumpur, Malaysia",
        "Mobile Developer | Contoh Berhad",
        "Telecommunications Engineer",
        "CONTOH TELCO BERHAD, MALAYSIA",
        "Jan 2019 - Present",
    ):
        assert not is_contact(line), line
        assert not is_address(line), line
