"""Employers the rules used to get wrong: a client, a team, an aside or a
career break taken for the employer, "Promoted to" in a title, and an
employer written in capitals read as a title. Every name here is invented;
the layouts copy real CVs."""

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
    # review of 1.137: nor is the label part of the value.
    for line, want in (
        ("Company: abc technologies", ("Software Engineer", "abc technologies")),
        ("Employer: Contoh Sdn Bhd", ("Software Engineer", "Contoh Sdn Bhd")),
        ("1. Company: abc technologies", ("Software Engineer", "abc technologies")),
        ("Role: software engineer", ("software engineer", None)),
        ("Contoh Sdn Bhd | Role: software engineer", ("software engineer", "Contoh Sdn Bhd")),
    ):
        text = HEAD + f"{line} | Jan 2019 \u2013 Present\nSoftware Engineer\n"
        p = parse_cv(text)
        assert_grounded(text, p)
        assert [j[:2] for j in jobs(p)] == [want], (line, jobs(p))
    # Review of the fix above: a labelled title naming its employer gives both (when no
    # other line names one), and a labelled employer gives no place.
    dates = "Jan 2019 \u2013 Present"
    for line, want in (
        (f"Position: Software Engineer at Contoh Sdn Bhd | {dates}", ("Software Engineer", "Contoh Sdn Bhd")),
        (f"Designation: Senior Engineer - Contoh Sdn Bhd | {dates}", ("Senior Engineer", "Contoh Sdn Bhd")),
        (
            f"Title: Senior Accountant \u2013 Contoh Sdn Bhd \u2013 {dates}",
            ("Senior Accountant", "Contoh Sdn Bhd"),
        ),
        (f"Designation: Senior Engineer - Contoh Apps | {dates}", ("Senior Engineer", "Contoh Apps")),
        (
            f"Company: Contoh Sdn Bhd, Kuala Lumpur | {dates}\nSoftware Engineer",
            ("Software Engineer", "Contoh Sdn Bhd"),
        ),
        (
            f"Company: Contoh Sdn Bhd - Kuala Lumpur | {dates}\nSoftware Engineer",
            ("Software Engineer", "Contoh Sdn Bhd"),
        ),
        (
            f"Role: IT Engineer - Storage and Backup | {dates}\nContoh Sdn Bhd",
            ("IT Engineer - Storage and Backup", "Contoh Sdn Bhd"),
        ),
    ):
        text = HEAD + f"{line}\n- Built things.\n"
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
    }
    for lines, want in cases.items():
        text = HEAD + lines
        p = parse_cv(text)
        assert_grounded(text, p)
        assert [j[:2] for j in jobs(p)] == [want], (lines, jobs(p))
    # Dated inside a job, the whole dashed title is a role, not a project.
    text = (
        HEAD + "Engineering Manager \u2014 Contoh Apps \u00b7 01/2019 \u2013 Present\n"
        "Senior Manager - Operations \u00b7 01/2019 \u2013 12/2021\n"
    )
    assert [j[:2] for j in jobs(parse_cv(text))] == [
        ("Engineering Manager", "Contoh Apps"),
        ("Senior Manager - Operations", None),
    ]
