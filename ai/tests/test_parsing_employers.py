"""Employers the rules used to get wrong: a client, a team, an aside or a
career break taken for the employer, "Promoted to" in a title, an employer
written in capitals read as a title, and a label or what was done on a
dated line. Every name here is invented; the layouts copy real CVs."""

from __future__ import annotations

from hiringplug_ai.parsing import parse_cv

from .test_parsing import assert_grounded, jobs

HEAD = "NUR AINA BINTI KAMAL\nnur.aina@example.com\n+60 0120000009\n\nWORK EXPERIENCE\n"


def test_a_client_is_not_the_employer() -> None:
    text = HEAD + "CONTOH GDC MALAYSIA | Mar 2018 - May 2021\nClient Negara Transport Agency (Australia)\n"
    p = parse_cv(text)
    assert_grounded(text, p)
    assert jobs(p)[0][:2] == (None, "CONTOH GDC MALAYSIA"), "the employer in capitals, never the client"


def test_a_team_size_or_an_aside_is_not_the_employer() -> None:
    text = HEAD + (
        "Decision Architect · Team:[4] | Sep 2022 - Present\n"
        "(Solutioned & Governed from Kuala Lumpur Hub)\n"
        "Senior Analyst · Team:[3] | Jan 2020 - Aug 2022\n"
    )
    p = parse_cv(text)
    assert [(t, c) for t, c, *_ in jobs(p)] == [("Decision Architect", None), ("Senior Analyst", None)]


def test_a_career_break_is_not_an_employer() -> None:
    text = HEAD + "Deputy Head of Operation | Sabbatical Leave | Sep 2013 - Jan 2015\n"
    assert jobs(parse_cv(text))[0][:2] == ("Deputy Head of Operation", None)


def test_promoted_to_is_not_part_of_the_title() -> None:
    text = (
        HEAD + "Promoted to Assistant Manager, Country Finance | Contoh Bank Berhad | Mar 2007 - Sep 2008\n"
    )
    assert jobs(parse_cv(text))[0][:2] == ("Assistant Manager, Country Finance", "Contoh Bank Berhad")


def test_team_lead_and_project_manager_are_titles() -> None:
    text = HEAD + (
        "Team Lead, Market Risk | Contoh Bank Berhad | Apr 2024 - Present\n"
        "Project Manager | Sistem Contoh Sdn Bhd | Jul 2003 - Dec 2007\n"
    )
    assert [(t, c) for t, c, *_ in jobs(parse_cv(text))] == [
        ("Team Lead, Market Risk", "Contoh Bank Berhad"),
        ("Project Manager", "Sistem Contoh Sdn Bhd"),
    ]


def test_a_headhunter_at_an_executive_search_firm() -> None:
    text = HEAD + (
        "Headhunter | Sampel Executive Search | Aug 2017 - Present\n"
        "Executive Search Consultant | Contoh Partners Sdn Bhd | Jan 2014 - Jul 2017\n"
    )
    assert [(t, c) for t, c, *_ in jobs(parse_cv(text))] == [
        ("Headhunter", "Sampel Executive Search"),  # the firm's name, not a title for its "Executive"
        ("Executive Search Consultant", "Contoh Partners Sdn Bhd"),
    ]


def test_executive_search_as_a_practice_is_part_of_the_title() -> None:
    """With nothing or a title before it, "Executive Search" is the practice a
    consultant works in, never the employer; a firm's name has its own name first."""
    lines = {
        "Senior Consultant - Executive Search | Contoh Sdn Bhd | Jan 2014 - Jul 2017": (
            "Senior Consultant - Executive Search",
            "Contoh Sdn Bhd",
        ),
        "Executive Search Partner | Contoh Partners Sdn Bhd | Jan 2014 - Jul 2017": (
            "Executive Search Partner",
            "Contoh Partners Sdn Bhd",
        ),
        "Partner, Executive Search | Contoh Partners Sdn Bhd | Jan 2014 - Jul 2017": (
            "Partner, Executive Search",
            "Contoh Partners Sdn Bhd",
        ),
        "Director - Executive Search | Contoh Sdn Bhd | Jan 2014 - Jul 2017": (
            "Director - Executive Search",
            "Contoh Sdn Bhd",
        ),
        "Sampel Executive Search | Senior Consultant | Jan 2014 - Jul 2017": (
            "Senior Consultant",
            "Sampel Executive Search",
        ),
        "Associate Director | Demo Executive Search Sdn Bhd | Jan 2014 - Jul 2017": (
            "Associate Director",
            "Demo Executive Search Sdn Bhd",
        ),
    }
    for line, want in lines.items():
        assert jobs(parse_cv(HEAD + line + "\n"))[0][:2] == want, line


def test_a_label_on_a_dated_line_is_not_the_title_or_employer() -> None:
    # Review of 1.127: ": <lowercase>" after a label ("Company: abc technologies")
    # was cut off as what was done, leaving the bare label word as the employer;
    # review of 1.137: nor is the label part of the value. The line is read as it
    # would be without its labels.
    want: tuple[str | None, str | None]
    for line, want in (
        ("Company: abc technologies", ("Software Engineer", "abc technologies")),
        ("Employer: Contoh Sdn Bhd", ("Software Engineer", "Contoh Sdn Bhd")),
        ("1. Company: abc technologies", ("Software Engineer", "abc technologies")),
        ("Role: software engineer", ("software engineer", None)),
    ):
        text = HEAD + f"{line} | Jan 2019 \u2013 Present\nSoftware Engineer\n"
        p = parse_cv(text)
        assert_grounded(text, p)
        assert [j[:2] for j in jobs(p)] == [want], (line, jobs(p))
    dates = "Jan 2019 \u2013 Present"
    for line, want in (
        (f"Company: abc technologies | {dates}", (None, "abc technologies")),
        (f"Company: Grab | {dates}", (None, "Grab")),
        (f"Contoh Sdn Bhd | Role: software engineer | {dates}", ("software engineer", "Contoh Sdn Bhd")),
        (f"Mara Labs | {dates} | Role: engineer", ("engineer", "Mara Labs")),
        (f"Position: Software Engineer at Contoh Sdn Bhd | {dates}", ("Software Engineer", "Contoh Sdn Bhd")),
        (f"Designation: Senior Engineer - Contoh Sdn Bhd | {dates}", ("Senior Engineer", "Contoh Sdn Bhd")),
        (f"Designation: Senior Engineer - Contoh Apps | {dates}", ("Senior Engineer", "Contoh Apps")),
        (
            f"Title: Senior Accountant \u2013 Contoh Sdn Bhd \u2013 {dates}",
            ("Senior Accountant", "Contoh Sdn Bhd"),
        ),
        (
            f"Company: Contoh Sdn Bhd, Kuala Lumpur | {dates}\nSoftware Engineer",
            ("Software Engineer", "Contoh Sdn Bhd"),
        ),
        (
            f"Company: Contoh Sdn Bhd - Kuala Lumpur | {dates}\nSoftware Engineer",
            ("Software Engineer", "Contoh Sdn Bhd"),
        ),
        (f"Role: Software Engineer - Grab | {dates}\nFull-time", ("Software Engineer", "Grab")),
        (f"Jawatan: Akauntan | {dates}\nSyarikat: Contoh Sdn Bhd", ("Akauntan", "Contoh Sdn Bhd")),
        (f"Designation: Customer Service | Singapore | {dates}\nSampelia", ("Customer Service", "Sampelia")),
        (
            f"Role: Country Manager - Malaysia | {dates}\nContoh Sdn Bhd",
            ("Country Manager - Malaysia", "Contoh Sdn Bhd"),
        ),
    ):
        text = HEAD + f"{line}\n- Built things.\n"
        p = parse_cv(text)
        assert_grounded(text, p)
        assert [j[:2] for j in jobs(p)] == [want], (line, jobs(p))
    # Review of the fix above: a label's own colon is no cut, but what was done after the
    # dates' colon still is: no title or employer with it, nor one lost to it.
    cv = "Aina Rahman\naina@example.com | 012-345 6789\nExperience\n"
    led = "built the payments app and led a team of five engineers"
    for line, want in (
        (
            f"Contoh Sdn Bhd | Role: Software Engineer ({dates}): {led}",
            ("Software Engineer", "Contoh Sdn Bhd"),
        ),
        (
            "Contoh Sdn Bhd | Position: Account Executive (2016 \u2013 2019): managed key accounts in the "
            "northern region",
            ("Account Executive", "Contoh Sdn Bhd"),
        ),
        (
            f"Contoh Sdn Bhd \u00b7 Designation: Senior Executive ({dates}): handled accounts payable, "
            "receivable and month-end closing",
            ("Senior Executive", "Contoh Sdn Bhd"),
        ),
        (
            f"Contoh Sdn Bhd \u2013 Title: Data Analyst ({dates}): built dashboards in Power BI for the "
            "finance team",
            ("Data Analyst", "Contoh Sdn Bhd"),
        ),
        (
            "Mara Labs | Role: Engineer (2015 - 2016): built the chat app used by 2 million people "
            "across Asia",
            ("Engineer", "Mara Labs"),
        ),
        ("Mara Labs, India | Role: Engineer (2015 - 2016): built the chat app", ("Engineer", "Mara Labs")),
        (f"Software Engineer | Employer: Contoh Apps ({dates}): {led}", ("Software Engineer", "Contoh Apps")),
        (
            f"Software Engineer | Company: Contoh Sdn Bhd ({dates}): {led}",
            ("Software Engineer", "Contoh Sdn Bhd"),
        ),
        (
            f"Contoh Sdn Bhd | Role: software engineer ({dates}): built the payments app",
            ("software engineer", "Contoh Sdn Bhd"),
        ),
    ):
        text = f"{cv}{line}\n- Did it.\n"
        p = parse_cv(text)
        assert_grounded(text, p)
        assert [j[:2] for j in jobs(p)] == [want], (line, jobs(p))
    # A project dated inside its employer's span is no job of its own called "Project".
    text = (
        HEAD + "Contoh Limited, Bangalore | Jan 2015 \u2013 Dec 2020\n"
        "Project: e-banking portal for a bank | Jan 2016 \u2013 Dec 2017\nBuilt it.\n"
    )
    p = parse_cv(text)
    assert_grounded(text, p)
    assert [j[1] for j in jobs(p)] == ["Contoh Limited"]
    assert "Project" not in {j[0] for j in jobs(p)}


def test_numbering_is_not_a_label_or_an_aside() -> None:
    # Review of 1.137: "(1) " was read as an aside, so ": built the chat app"
    # stayed on the line and the employer was lost.
    text = HEAD + (
        "(1) Mara Labs, India (2015 - 2016): built the chat app\n"
        "(2) Sampel Tech, Malaysia (2016 - 2018): ran the servers\n"
    )
    p = parse_cv(text)
    assert_grounded(text, p)
    assert [j[:2] for j in jobs(p)] == [(None, "Mara Labs"), (None, "Sampel Tech")]


def test_a_department_after_a_dashed_title_is_part_of_the_title() -> None:
    # Review of 1.137: "Senior Manager - Operations" is one title, never the
    # employer "Operations"; the employer is on its own line.
    cases = {
        "Senior Manager - Operations | 01/2019 \u2013 Present\nContoh Apps\n": (
            "Senior Manager - Operations",
            "Contoh Apps",
        ),
        "Contoh Apps\nSenior Manager - Finance | 01/2019 \u2013 Present\n": (
            "Senior Manager - Finance",
            "Contoh Apps",
        ),
        "Assistant Manager - HR | 01/2019 \u2013 Present\nContoh Sdn Bhd\n": (
            "Assistant Manager - HR",
            "Contoh Sdn Bhd",
        ),
        "Manager - Risk & Compliance | Contoh Bank Berhad | 01/2019 \u2013 Present\n": (
            "Manager - Risk & Compliance",
            "Contoh Bank Berhad",
        ),
        "Role: Senior Manager - Operations | 01/2019 \u2013 Present\nContoh Apps\n": (
            "Senior Manager - Operations",
            "Contoh Apps",
        ),
        # Review of the fix above: on one line with an employer that does not read like a firm.
        "Senior Manager - Operations | Sampelia | 01/2019 \u2013 Present\n": (
            "Senior Manager - Operations",
            "Sampelia",
        ),
        "Senior Manager - Operations \u00b7 Sampelia \u00b7 01/2019 \u2013 Present\n": (
            "Senior Manager - Operations",
            "Sampelia",
        ),
        "Assistant Manager - HR | Kontoh | 2019 \u2013 Present\n": ("Assistant Manager - HR", "Kontoh"),
        "Manager - Finance | Lorema | 2019 \u2013 Present\n": ("Manager - Finance", "Lorema"),
        "Engineer - Data | Contoh Apps | 01/2019 \u2013 Present\n": ("Engineer - Data", "Contoh Apps"),
        # Review of the fix above: a place or how the work is done beside it is no part of the title.
        "Sampelia Sdn Bhd\nAssistant Manager - HR | Petaling Jaya | 01/2019 \u2013 Present\n": (
            "Assistant Manager - HR",
            "Sampelia Sdn Bhd",
        ),
        "Executive - Finance | Kuala Lumpur | Jan 2019 \u2013 Present\nContoh Sdn Bhd\n": (
            "Executive - Finance",
            "Contoh Sdn Bhd",
        ),
        "Executive - Finance   Kuala Lumpur   Jan 2019 \u2013 Present\nContoh Sdn Bhd\n": (
            "Executive - Finance",
            "Contoh Sdn Bhd",
        ),
        "Executive - Finance | Hybrid | Jan 2019 \u2013 Present\nContoh Sdn Bhd\n": (
            "Executive - Finance",
            "Contoh Sdn Bhd",
        ),
        "Assistant Manager - Finance | Remote | 01/2019 \u2013 Present\nContoh Pte Ltd\n": (
            "Assistant Manager - Finance",
            "Contoh Pte Ltd",
        ),
        "Lorema Bank Berhad\nLead - Data | Kuala Lumpur, Malaysia | 01/2019 \u2013 Present\n": (
            "Lead - Data",
            "Lorema Bank Berhad",
        ),
        "Senior Manager - Operations \u00b7 Kuala Lumpur \u00b7 01/2019 \u2013 Present\nSampelia Sdn Bhd\n": (
            "Senior Manager - Operations",
            "Sampelia Sdn Bhd",
        ),
        # Review of the fix above: a place after the department, set apart by a dash, is no part of it.
        "Executive - Finance \u2013 Kuala Lumpur \u2013 Jan 2019 \u2013 Present\nContoh Sdn Bhd\n": (
            "Executive - Finance",
            "Contoh Sdn Bhd",
        ),
        "Manager - Operations \u2013 Kuala Lumpur, Malaysia \u2013 2019 \u2013 Present\nSampel Pte Ltd\n": (
            "Manager - Operations",
            "Sampel Pte Ltd",
        ),
    }
    for lines, want in cases.items():
        text = HEAD + lines
        p = parse_cv(text)
        assert_grounded(text, p)
        assert [j[:2] for j in jobs(p)] == [want], (lines, jobs(p))
    # Review of the fix above: a place after a title's dash names the title's region and stays.
    for title in (
        *("Country Manager - Malaysia", "Regional Manager - APAC", "Head of Sales - ASEAN"),
        *("Branch Manager - Kuala Lumpur", "Account Manager \u2013 Singapore"),
    ):
        text = HEAD + f"{title} | 01/2019 \u2013 Present\nContoh Sdn Bhd\n"
        assert [j[:2] for j in jobs(parse_cv(text))] == [(title, "Contoh Sdn Bhd")], title
    # Dated inside a job, the whole dashed title is a role, not a project.
    text = (
        HEAD + "Engineering Manager \u2014 Contoh Apps \u00b7 01/2019 \u2013 Present\n"
        "Senior Manager - Operations \u00b7 01/2019 \u2013 12/2021\n"
    )
    assert [j[:2] for j in jobs(parse_cv(text))] == [
        ("Engineering Manager", "Contoh Apps"),
        ("Senior Manager - Operations", None),
    ]
