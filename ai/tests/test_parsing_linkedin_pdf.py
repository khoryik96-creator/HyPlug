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


def test_a_cv_with_a_linkedin_link_and_durations_is_read_as_any_cv() -> None:
    text = """Aaron Sample
Petaling Jaya, Selangor
aaron@example.com | 017-000 0000 | linkedin.com/in/aaron-sample

EXPERIENCE
Senior Software Engineer
Awan Contoh Sdn Bhd
Jan 2022 - Present (2 years)
- Built payment APIs in Go
Software Engineer
Bintang Sampel Sdn Bhd
Jun 2019 - Dec 2021 (2 years 6 months)
- Mobile backend in Node.js
"""
    p = parse_cv(text)
    assert [(t, c) for t, c, *_ in jobs(p)] == [
        ("Senior Software Engineer", "Awan Contoh Sdn Bhd"),
        ("Software Engineer", "Bintang Sampel Sdn Bhd"),
    ]


_HEAD = """Contact
jane@example.com
www.linkedin.com/in/jane-sample-0000 (LinkedIn)
Jane Sample
Manager at Sampel Bank
Experience
"""


def test_a_linkedin_title_wrapped_without_a_mark_is_read_whole_under_its_company() -> None:
    body = """Contoh Bank Berhad
Executive Director, Enterprise Architecture
Group Technology Office
March 2022 - Present (2 years 9 months)
Contoh Pharma Asia Pte Ltd
Director, Regional Supply Chain Planning and
Analytics for the Asia Pacific Consumer Health and
Wellness Division, covering Southeast Asia and
Greater China Markets
May 2016 - February 2022 (5 years 10 months)
"""
    p = parse_cv(_HEAD + body)
    assert [(t, c) for t, c, *_ in jobs(p)] == [
        ("Executive Director, Enterprise Architecture Group Technology Office", "Contoh Bank Berhad"),
        (
            "Director, Regional Supply Chain Planning and Analytics for the Asia Pacific Consumer Health "
            "and Wellness Division, covering Southeast Asia and Greater China Markets",
            "Contoh Pharma Asia Pte Ltd",
        ),
    ]


def test_a_linkedin_description_whose_lines_wrap_like_titles_is_no_title_or_company() -> None:
    """A description's lines, cut where the PDF's column ends, can start with a
    capital and end mid-sentence: the next job is still read up from its dates."""
    body = """Contoh Consulting Asia
Director, Data Transformation
January 2026 - August 2026 (8 months)
Singapore
Lead the regional data practice for banks and insurers
Cross-Cloud Partnerships: Partner with two hyperscalers and
Joint Go-To-Market, building production systems
Sampel Bank Berhad
Executive Director (Enterprise Architecture + Cloud Engineering) -
Group Technology Architecture
March 2022 - August 2025 (3 years 6 months)
Kuala Lumpur, Malaysia
Ran the bank's architecture board and
Cloud Migration of the core systems
Contoh Cloud APAC
Director of Solutions Architecture
February 2021 - March 2022 (1 year 2 months)
"""
    p = parse_cv(_HEAD + body)
    assert [(t, c) for t, c, *_ in jobs(p)] == [
        ("Director, Data Transformation", "Contoh Consulting Asia"),
        (
            "Executive Director (Enterprise Architecture + Cloud Engineering) - "
            "Group Technology Architecture",
            "Sampel Bank Berhad",
        ),
        ("Director of Solutions Architecture", "Contoh Cloud APAC"),
    ]
    assert_grounded(_HEAD + body, p)


def test_a_linkedin_roles_description_in_a_phrase_is_no_company() -> None:
    body = """Sampel Bank Berhad
6 years
Senior Manager
January 2022 - Present (3 years)
Kuala Lumpur, Malaysia
Digital transformation programme
Manager
January 2019 - December 2021 (3 years)
Contoh Insurance
Executive
March 2015 - December 2018 (3 years 10 months)
"""
    p = parse_cv(_HEAD + body)
    assert [(t, c) for t, c, *_ in jobs(p)] == [
        ("Senior Manager", "Sampel Bank Berhad"),
        ("Manager", "Sampel Bank Berhad"),
        ("Executive", "Contoh Insurance"),
    ]


def test_a_linkedin_marked_cv_listing_titles_before_companies_is_read_as_any_cv() -> None:
    body = """Senior Software Engineer
Awan Contoh Sdn Bhd
Jan 2022 - Present (2 years)
Software Engineer
Bintang Sampel Sdn Bhd
Jun 2019 - Dec 2021 (2 years 6 months)
"""
    p = parse_cv(_HEAD + body)
    assert [(t, c) for t, c, *_ in jobs(p)] == [
        ("Senior Software Engineer", "Awan Contoh Sdn Bhd"),
        ("Software Engineer", "Bintang Sampel Sdn Bhd"),
    ]


def test_a_main_heading_after_a_page_footer_keeps_its_own_section_past_a_blank_line() -> None:
    text = """Tan Sample
Penang | tan@example.com | 012-555 1212

WORK EXPERIENCE
Senior Engineer | Contoh Semiconductor Sdn Bhd | 2019 - Present
- Yield improvement
Page 1 of 2
EDUCATION
Master of Engineering, Universiti Sampel, 2016

Bachelor of Engineering, Universiti Sampel, 2012
"""
    lines = read_lines(text)
    assert next(x for x in lines if x.text.startswith("Bachelor")).section == "education"
    p = parse_cv(text)
    assert len(jobs(p)) == 1
    assert len(p.education) == 2


def test_a_linkedin_profiles_city_after_its_headline_is_where_they_live() -> None:
    text = """Contact
rajesh@example.com
www.linkedin.com/in/rajesh-sample (LinkedIn)
Top Skills
Supply Chain
Rajesh Sample
Director at Contoh Pharma Asia
Singapore
Experience
Contoh Pharma Asia Pte Ltd
Director
May 2021 - Present (3 years 7 months)
"""
    p = parse_cv(text)
    assert v(p.location) == "Singapore"
    assert_grounded(text, p)
