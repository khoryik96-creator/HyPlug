"""LinkedIn profiles saved as PDF ("Save to PDF"), as HyPlug's PDF reader
gives their text: the sidebar's rest after page 1's footer, a Chinese name in
full-width brackets, titles wrapped over two lines, several roles under one
company. Everyone and everything here is invented."""

from __future__ import annotations

from hiringplug_ai.parsing import parse_cv
from hiringplug_ai.parsing.layout import read_lines

from .test_parsing import assert_grounded, jobs, v

PROFILE = """\uff08陈美玲\uff09Tan Mei Ling
Regional Finance Transformation Leader
Kuala Lumpur, Malaysia
Contact
Kuala Lumpur
+60 12-000 0001 (Mobile)
meiling.tan@example.com
www.linkedin.com/in/tanmeiling-example
Summary
Finance leader across shared services and audit, building teams that close
the books in three days.
Experience
Contoh Consulting Asia
Director, Finance Transformation (Principal Finance Architect & Forward-
Deployed Delivery Lead)
January 2026 - August 2026 (8 months)
Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia
Led the regional finance transformation practice for banks and insurers.
Page 1 of 3
(LinkedIn)
Top Skills
Financial Reporting
Shared Services
Languages
English (Native or Bilingual)
Malay (Native or Bilingual)

across six markets, with partner firms
Sampel Bank Berhad
Executive Director (Finance Operations + Reporting) -
Group Finance Shared Services
March 2022 - August 2025 (3 years 6 months)
Singapore
Ran the group's close and reporting
including the regulators' returns
Maju Holdings
5 years 2 months
Senior Finance Manager
January 2019 - February 2022 (3 years 2 months)
Petaling Jaya, Selangor, Malaysia
Led a team of twelve.
Finance Manager
January 2017 - January 2019 (2 years 1 month)
Page 2 of 3
Universiti Contoh
Graduate Research Assistant
2014 - 2016 (2 years)
Researched audit sampling for the faculty.

Kopi Sampel Sdn Bhd
Audit Associate
2013 - 2013 (less than a year)
Kuala Lumpur
Page 3 of 3
Education
Universiti Contoh
Master of Accounting · (2016)
"""


def test_a_linkedin_profile_pdf_has_its_name_and_every_job_with_its_company_and_title() -> None:
    p = parse_cv(PROFILE, "Profile.pdf")
    assert v(p.fullName) == "Tan Mei Ling", "the Chinese name in full-width brackets set aside"
    assert v(p.location) == "Kuala Lumpur, Malaysia"
    assert [(t, c) for t, c, *_ in jobs(p)] == [
        (
            "Director, Finance Transformation (Principal Finance Architect & Forward-Deployed Delivery Lead)",
            "Contoh Consulting Asia",
        ),
        (
            "Executive Director (Finance Operations + Reporting) - Group Finance Shared Services",
            "Sampel Bank Berhad",
        ),
        ("Senior Finance Manager", "Maju Holdings"),  # under its total time there
        ("Finance Manager", "Maju Holdings"),  # the same company's earlier role
        ("Graduate Research Assistant", "Universiti Contoh"),  # a university, as an employer
        ("Audit Associate", "Kopi Sampel Sdn Bhd"),
    ]
    assert jobs(p)[0][2:4] == ("2026-01", "2026-08"), "ended: the newest all the same"
    assert_grounded(PROFILE, p)


def test_the_page_after_a_linkedin_sidebar_goes_on_with_the_work_history() -> None:
    lines = read_lines(PROFILE)
    assert next(x for x in lines if x.text == "Malay (Native or Bilingual)").section == "other", "Languages"
    assert next(x for x in lines if x.text == "Sampel Bank Berhad").section == "experience", "page 2"


def test_a_name_in_full_width_brackets_after_it_is_set_aside_too() -> None:
    p = parse_cv("Tan Mei Ling \uff08陈美玲\uff09\nFinance Manager\nmeiling.tan@example.com\n")
    assert v(p.fullName) == "Tan Mei Ling"


def test_dates_with_durations_without_a_linkedin_link_are_read_as_any_cv() -> None:
    text = "Experience\nSampel Bank Berhad\nAccountant\nMarch 2022 - August 2025 (3 years 6 months)\n"
    p = parse_cv(text)
    assert [(t, c) for t, c, *_ in jobs(p)] == [("Accountant", "Sampel Bank Berhad")]
