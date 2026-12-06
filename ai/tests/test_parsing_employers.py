"""Employers the rules used to get wrong: a client, a team, an aside or a
career break taken for the employer, "Promoted to" in a title, an employer
written in capitals read as a title, and a side job's employer told from a
project's name or stack. Every name here is invented; the layouts copy real
CVs."""

from __future__ import annotations

from hiringplug_ai.parsing import parse_cv

from .test_parsing import assert_grounded, jobs, v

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


def test_a_side_job_with_its_employer_under_its_title_stays_a_job() -> None:
    # Review of 1.137: "title | dates" over its employer, as the job it is dated
    # inside has it; a side job whose title names no role was dropped as a project.
    side = "Part-time Barista | 06/2020 \u2013 12/2021\nKopi Sampel\n- Made coffee.\n"
    for main in ("Software Engineer II", "Co-founder", "Senior Software Engineer"):
        text = f"Experience\n{main} | 01/2019 \u2013 Present\nContoh Apps\n- Built things.\n{side}"
        got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
        assert got == [(main, "Contoh Apps"), ("Part-time Barista", "Kopi Sampel")], (main, got)
    above = (
        "Experience\nContoh Apps\nSoftware Engineer II | 01/2019 \u2013 Present\n- Built things.\n"
        "Kopi Sampel\nPart-time Barista | 06/2020 \u2013 12/2021\n- Made coffee.\n"
    )
    got = [(v(j.title), v(j.company)) for j in parse_cv(above).experience]
    assert got == [("Software Engineer II", "Contoh Apps"), ("Part-time Barista", "Kopi Sampel")]
    job = "Experience\nSoftware Engineer II | 01/2019 \u2013 Present\nContoh Apps\n- Built things.\n"
    for title, under in (
        ("Weekend Barista", "Kopi Sampel"),
        ("Freelance Photographer", "Studio Sampel"),
        ("Casual Waiter", "Restoran Sampel"),
    ):
        text = f"{job}{title} | 06/2020 \u2013 12/2021\n{under}\n- Did it.\n"
        got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
        assert got == [("Software Engineer II", "Contoh Apps"), (title, under)], (title, got)
    # A project's stack, duty, place, tagline, link, figure or label, or the job's own
    # employer, under it is still none of its own (review of the fix above: only a side
    # job's title, "Part-time Barista", takes the name under it).
    for under in (
        *("Flutter", "Built it.", "Kotlin, Compose", "Contoh Apps", "Kuala Lumpur", "Personal project"),
        *("Side project", "Open source", "Internal tool", "Freelance", "Volunteer", "Mobile", "AWS"),
        *("Node.js + AWS", "Swift / UIKit", "Go", "Vue 3", "React 18", "Java Spring", "Ruby on Rails"),
        *("Stack: Swift", "Award: Best App", "100k downloads", "github.com/aina/chatbuddy"),
        *("Shipped to 2M users", "Wallet app for SMEs", "Payments team", "Contoh Apps (internal)"),
    ):
        text = f"{job}Payments revamp | 2025 \u2013 Present\n{under}\n- Built it.\n"
        got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
        assert got == [("Software Engineer II", "Contoh Apps")], (under, got)
    tagline = "ChatBuddy | 06/2025 \u2013 Present\nSwiftUI app for kids\n- Built it.\n"
    got = [(v(j.title), v(j.company)) for j in parse_cv(job + tagline).experience]
    assert got == [("Software Engineer II", "Contoh Apps")], got
    # Review of the fix above: nor is a project or an event named with such a word ("Weekend
    # project", "Smart contract audit"), nor words rather than a name under a side job's title.
    for title, under in (
        *(("Weekend project", u) for u in ("Recipe Finder", "Budget tracker for students")),
        *(("Freelance projects", "Websites for SMEs"), ("Contract Project", "Wallet revamp")),
        *(("Smart contract audit", "Ethereum"), ("Smart Contract Platform", "Solidity")),
        *(("Weekend hackathon", u) for u in ("Best UX", "Winner", "Runner up", "First place")),
        *(("Casual game", u) for u in ("Godot", "Puzzle game for kids")),
        *(("Part-time Barista", u) for u in ("Made coffee for customers", "Weekends only", "Barista duties")),
        *(("Part-time Barista", u) for u in ("Night shifts", "Online")),
        # Review of the fix above: a course, a sale or a portfolio held at a weekend or for a season.
        *(("Weekend Classes", "Python For Beginners"), ("Weekend Course", "Google Data Analytics")),
        *(("Full-time Role", "Promoted To Senior"), ("Freelance Portfolio", "Behance")),
        *(("Seasonal Sale", "Raya Promotion"), ("Weekend Workshop", "Design Thinking")),
        *(("Freelance Writing", "Medium"), ("Contract Work", "Kopi Sampel")),
    ):
        text = f"{job}{title} | 06/2020 \u2013 12/2021\n{under}\n- Did it.\n"
        got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
        assert got == [("Software Engineer II", "Contoh Apps")], (title, under, got)
    holder = "Experience\nContoh Apps\nSoftware Engineer II | 01/2019 \u2013 Present\n- Built things.\n"
    volunteer = "Community\nVolunteer | 06/2020 \u2013 12/2021\n- Did it.\n"
    got = [(v(j.title), v(j.company)) for j in parse_cv(holder + volunteer).experience]
    assert got == [("Software Engineer II", "Contoh Apps")], got
    # Employers above their dates: a sub-heading over a project is none of its employer.
    for heading in ("Selected projects", "Highlights", "Personal project", "Open source", "Notable work"):
        text = (
            "Experience\nContoh Apps\nSoftware Engineer II | 01/2019 \u2013 Present\n- Built things.\n"
            f"{heading}\nPayments revamp | 2025 \u2013 Present\n- Built it.\n"
        )
        got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
        assert got == [("Software Engineer II", "Contoh Apps")], (heading, got)


def test_a_project_takes_no_technology_for_its_employer() -> None:
    # Review of 1.137: a stack split by "|" or "\u00b7" on a project's dated line, or
    # one technology after its name, is no employer set apart.
    head = "Experience\nSenior iOS Developer \u2014 Mindvalley \u00b7 07/2024 \u2013 Present\n"
    for project in (
        "ChatBuddy | Flutter | Firebase | 06/2025 \u2013 Present",
        "ChatBuddy \u00b7 Swift \u00b7 06/2025 \u2013 Present",
        "BlinkLife (iOS app) \u2014 SwiftUI \u00b7 06/2025 \u2013 Present",
        "ChatBuddy | React Native / Expo | 06/2025 \u2013 Present",
    ):
        got = [(v(j.title), v(j.company)) for j in parse_cv(f"{head}{project}\nBuilt it.\n").experience]
        assert got == [("Senior iOS Developer", "Mindvalley")], (project, got)
    # Review of the fix above: one with a version or a bracket, or one the list above
    # missed, is no employer either.
    for tech in (
        *("AWS", "UIKit", "Go", "Swift 5", "React 18", "iOS 17", "React Native (Expo)", "Core Data"),
        *("SwiftUI + Combine", "Kotlin Multiplatform", ".NET Core", "ASP.NET", "Power BI", "Tableau"),
    ):
        for project in (
            f"ChatBuddy \u2014 {tech} \u00b7 06/2025 \u2013 Present",
            f"ChatBuddy | {tech} | 06/2025 \u2013 Present",
        ):
            got = [(v(j.title), v(j.company)) for j in parse_cv(f"{head}{project}\nBuilt it.\n").experience]
            assert got == [("Senior iOS Developer", "Mindvalley")], (project, got)
    # Review of the fix above: a shop a seller hosts on, a year after a name, an employer
    # with its stack after it, or a café that shares a technology's name is still a side
    # job's employer, as before.
    main = "Experience\nDigital Marketing Executive | Contoh Sdn Bhd | 01/2019 \u2013 Present\n- Ran ads.\n"
    for side, want in (
        ("Live Host | Shopee | 01/2022 \u2013 12/2022", ("Live Host", "Shopee")),
        ("Live Host \u2014 Shopee \u00b7 01/2022 \u2013 12/2022", ("Live Host", "Shopee")),
        ("Brand Ambassador | Lazada | 01/2022 \u2013 12/2022", ("Brand Ambassador", "Lazada")),
    ):
        text = f"{main}{side}\n- Hosted live sales.\nSkills\nShopee, Lazada, TikTok Shop, Canva\n"
        got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
        assert got == [("Digital Marketing Executive", "Contoh Sdn Bhd"), want], (side, got)
    text = (
        "Experience\nSoftware Engineer | Contoh Apps | 01/2019 \u2013 Present\n- Built.\n"
        "Volunteer | Expo 2020 | 10/2021 \u2013 03/2022\n- Did it.\n"
    )
    got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
    assert got == [("Software Engineer", "Contoh Apps"), ("Volunteer", "Expo 2020")], got
    for side, want in (
        ("Volunteer | Code for Sampel | Python | Django", ("Volunteer", "Code for Sampel")),
        ("Barista | Unity", ("Barista", "Unity")),
        ("Community Builder | AWS", ("Community Builder", "AWS")),
        ("Ambassador \u00b7 Figma", ("Ambassador", "Figma")),
    ):
        text = f"{head}{side} | 06/2025 \u2013 Present\nMade coffee.\n"
        got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
        assert got == [("Senior iOS Developer", "Mindvalley"), want], (side, got)
    # A side job's employer with its place, or how the job is held, beside it is still set apart.
    for side in (
        "Barista | Kopi Sampel | Kuala Lumpur | 06/2025 \u2013 Present",
        "Barista \u2014 Kopi Sampel \u00b7 06/2025 \u2013 Present",
        "Barista | Kopi Sampel | Part-time | 06/2025 \u2013 Present",
        "Barista \u00b7 Kopi Sampel \u00b7 Full-time \u00b7 06/2025 \u2013 Present",
        "Barista | Kopi Sampel | (Contract) | 06/2025 \u2013 Present",
        *(
            f"Barista | Kopi Sampel | {held} | 06/2025 \u2013 Present"
            for held in ("Freelance", "Casual", "Temporary")
        ),
        # Review of the fix above: a town the parser does not know, or other words for how it is held.
        "Barista \u00b7 Kopi Sampel \u00b7 Makati City \u00b7 06/2025 \u2013 Present",
        *(
            f"Barista | Kopi Sampel | {held} | 06/2025 \u2013 Present"
            for held in ("Tampines", "On-site", "Weekends", "Self-employed", "Contract role")
        ),
        "Barista | Kopi Sampel | Part-Time Role | 06/2025 \u2013 Present",
    ):
        got = [(v(j.title), v(j.company)) for j in parse_cv(f"{head}{side}\nMade coffee.\n").experience]
        assert got == [("Senior iOS Developer", "Mindvalley"), ("Barista", "Kopi Sampel")], (side, got)
