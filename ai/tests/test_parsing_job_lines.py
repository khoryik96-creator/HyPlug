"""A job's title and company, and which job is the current one, from the
shapes of job lines CVs use: "Title, Company" on one line, either way round, a
company with no company word, a department after a title, a tab between the
parts, the job's place on the line below its dates. Every name, number and
employer here is invented."""

from __future__ import annotations

from hiringplug_ai.parsing import parse_cv

from .test_parsing import assert_grounded, jobs


def read(text: str) -> list[tuple[str | None, str | None, str | None, str | None, bool]]:
    p = parse_cv(text)
    assert_grounded(text, p)
    return jobs(p)


def test_title_and_company_with_a_comma_between_them_on_a_dated_line() -> None:
    assert read(
        "Lim Chee Keong\nShah Alam, Selangor\n\nWORK EXPERIENCE\n"
        "Sales Engineer, Kawalan Sampel Sdn Bhd, Jan 2020 - Present\n- Quoted control panels\n"
        "Technical Executive, Contoh Automation Sdn Bhd, Jun 2016 - Dec 2019\n"
    ) == [
        ("Sales Engineer", "Kawalan Sampel Sdn Bhd", "2020-01", None, True),
        ("Technical Executive", "Contoh Automation Sdn Bhd", "2016-06", "2019-12", False),
    ]
    # Dates first, with a column gap.
    assert read(
        "Chong Kah Yee\n\nEMPLOYMENT\n2015 - 2018   Production Engineer, Contoh Precision Sdn Bhd\n"
        "2018 - 2024   Quality Engineer, Teknik Sampel Sdn Bhd\n"
    ) == [
        ("Production Engineer", "Contoh Precision Sdn Bhd", "2015", "2018", False),
        ("Quality Engineer", "Teknik Sampel Sdn Bhd", "2018", "2024", False),
    ]


def test_company_then_title_with_a_comma_and_the_dates_in_brackets() -> None:
    assert read(
        "Siti Hajar Ismail\nProcurement Executive\n\nExperience\n"
        "Sinar Contoh Berhad, Procurement Executive (Aug 2020 - Now)\n"
        "Contoh Plastics Sdn Bhd, Purchasing Assistant (Jan 2018 - Jul 2020)\n"
    ) == [
        ("Procurement Executive", "Sinar Contoh Berhad", "2020-08", None, True),
        ("Purchasing Assistant", "Contoh Plastics Sdn Bhd", "2018-01", "2020-07", False),
    ]


def test_a_company_with_no_company_word_after_the_title() -> None:
    assert read(
        "Michelle Yap\nKuala Lumpur, Malaysia\n\nEXPERIENCE\nSenior Recruiter, Shopee\n2022 – Present\n"
        "Talent Acquisition Executive, Lazada\n2019 – 2022\n"
    ) == [
        ("Senior Recruiter", "Shopee", "2022", None, True),
        ("Talent Acquisition Executive", "Lazada", "2019", "2022", False),
    ]
    assert read(
        "Farah Nadia binti Kamal\n\nEXPERIENCE\nFounder, Kedai Bunga Contoh                     Mar 2020 – Present\n"
        "Marketing Executive, Contoh Media Sdn Bhd       Jun 2016 – Feb 2020\n"
    ) == [
        ("Founder", "Kedai Bunga Contoh", "2020-03", None, True),
        ("Marketing Executive", "Contoh Media Sdn Bhd", "2016-06", "2020-02", False),
    ]


def test_oldest_first_the_current_job_keeps_its_own_title_and_company() -> None:
    # Each job its own; none swallows the next ("Finance Manager" read as at Sampel Trading).
    assert read(
        "MOHD HAFIZ BIN HASSAN\nCheras, Kuala Lumpur\n\nWORK HISTORY\n"
        "Accounts Assistant, Sampel Trading Sdn Bhd, 2010 - 2014\nFinance Executive, Maybank, 2014 - 2019\n"
        "Finance Manager, Maybank, 2019 - Present\n"
    ) == [
        ("Accounts Assistant", "Sampel Trading Sdn Bhd", "2010", "2014", False),
        ("Finance Executive", "Maybank", "2014", "2019", False),
        ("Finance Manager", "Maybank", "2019", None, True),
    ]


def test_an_employer_ending_before_a_role_does_is_not_that_roles_employer() -> None:
    assert read("EMPLOYMENT\nContoh Bank Berhad | 2014 - 2019\nFinance Manager | 2019 - Present\n") == [
        (None, "Contoh Bank Berhad", "2014", "2019", False),
        ("Finance Manager", None, "2019", None, True),
    ]


def test_a_title_with_its_department_or_region_after_a_comma_is_one_title() -> None:
    assert read(
        "Nabilah binti Osman\n\nEMPLOYMENT\nContoh Automotive Sdn Bhd\nExecutive, Human Resources\n"
        "Feb 2021 – Present\nSampel Parts Sdn Bhd\nAssistant, Human Resources\nMar 2018 – Jan 2021\n"
    ) == [
        ("Executive, Human Resources", "Contoh Automotive Sdn Bhd", "2021-02", None, True),
        ("Assistant, Human Resources", "Sampel Parts Sdn Bhd", "2018-03", "2021-01", False),
    ]
    assert read(
        "Kelvin Ng Wei Jie\n\nEXPERIENCE\nContoh Retail Berhad\nManager, IT Services\nJan 2020 – Present\n"
        "Sampel Bank Berhad\nAssistant Manager, Customer Solutions\nJun 2015 – Dec 2019\n"
    ) == [
        ("Manager, IT Services", "Contoh Retail Berhad", "2020-01", None, True),
        ("Assistant Manager, Customer Solutions", "Sampel Bank Berhad", "2015-06", "2019-12", False),
    ]
    assert read("EXPERIENCE\nHead of Sales, Asia Pacific | Contoh Sdn Bhd | 2021 - Present\n") == [
        ("Head of Sales, Asia Pacific", "Contoh Sdn Bhd", "2021", None, True),
    ]


def test_tabs_between_title_company_and_dates() -> None:
    assert read(
        "EXPERIENCE\nNetwork Engineer\tContoh Telekom Berhad\tJan 2021 – Present\n"
        "Network Technician\tSampel Networks Sdn Bhd\tJun 2017 – Dec 2020\n"
    ) == [
        ("Network Engineer", "Contoh Telekom Berhad", "2021-01", None, True),
        ("Network Technician", "Sampel Networks Sdn Bhd", "2017-06", "2020-12", False),
    ]


def test_the_company_above_the_title_not_the_next_jobs_lines() -> None:
    # A company with no company word above its title, then the dates and the place: not the
    # next job's "Contoh Bank Berhad", nor its town ("Bayan Lepas", "Port Klang") read as one.
    assert read(
        "EXPERIENCE\nSampel Pay\nProduct Manager\nMarch 2022 - Present (2 years 9 months)\n"
        "Kuala Lumpur, Malaysia\nContoh Bank Berhad\nAssociate Product Manager\n"
        "July 2019 - February 2022 (2 years 8 months)\n"
    ) == [
        ("Product Manager", "Sampel Pay", "2022-03", None, True),
        ("Associate Product Manager", "Contoh Bank Berhad", "2019-07", "2022-02", False),
    ]
    assert read(
        "EXPERIENCE\nContoh Semiconductor\nSenior Quality Engineer\nJuly 2014 - December 2017\n"
        "Bayan Lepas, Penang, Malaysia\nKargo Contoh\nOperations Manager\nJune 2008 - June 2014\n"
        "Port Klang, Selangor, Malaysia\nLumen Electronics\nProcess Engineer\nJune 2005 - May 2008\n"
        "Kulim, Kedah, Malaysia\n"
    ) == [
        ("Senior Quality Engineer", "Contoh Semiconductor", "2014-07", "2017-12", False),
        ("Operations Manager", "Kargo Contoh", "2008-06", "2014-06", False),
        ("Process Engineer", "Lumen Electronics", "2005-06", "2008-05", False),
    ]


def test_a_town_line_alone_is_no_employer() -> None:
    assert read("EXPERIENCE\nProcess Engineer\nJune 2008 - December 2010\nKulim, Kedah, Malaysia\n") == [
        ("Process Engineer", None, "2008-06", "2010-12", False),
    ]


def test_a_name_with_its_city_and_country_is_still_an_employer() -> None:
    assert read("EXPERIENCE\nProduct Manager\nSampel Pay, Kuala Lumpur, Malaysia | Jan 2020 - Present\n") == [
        ("Product Manager", "Sampel Pay", "2020-01", None, True),
    ]
    assert read("EXPERIENCE\nProcess Engineer\nJune 2008 - December 2010\nGebeng, Pahang, Malaysia\n") == [
        ("Process Engineer", None, "2008-06", "2010-12", False),
    ]
