"""Side jobs and projects dated inside a job: a side job's or a programme
role's employer told from a project's name, its stack, or a note under its
title. Every name here is invented; the layouts copy real CVs."""

from __future__ import annotations

from hiringplug_ai.parsing import parse_cv

from .test_parsing import v


def test_what_is_under_a_projects_or_side_jobs_title_is_no_employer() -> None:
    # Review of 1.137 (C7): a side job dated inside a job ("Part-time Barista | dates" over
    # "Kopi Sampel") is still left out, a known limit: telling its employer from a note, a
    # sub-heading or a project's tagline on that line kept taking the wrong one. So nothing
    # on the line next to a dated item's title makes it a job.
    job = "Experience\nSoftware Engineer II | 01/2019 \u2013 Present\nContoh Apps\n- Built things.\n"
    # A project's stack, duty, place, tagline, link, figure or label, or the job's own employer.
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
    # A project or an event named with a side job's word ("Weekend project", "Smart contract
    # audit"), and words rather than a name under a side job's title.
    for title, under in (
        *(("Weekend project", u) for u in ("Recipe Finder", "Budget tracker for students")),
        *(("Freelance projects", "Websites for SMEs"), ("Contract Project", "Wallet revamp")),
        *(("Smart contract audit", "Ethereum"), ("Smart Contract Platform", "Solidity")),
        *(("Weekend hackathon", u) for u in ("Best UX", "Winner", "Runner up", "First place")),
        *(("Casual game", u) for u in ("Godot", "Puzzle game for kids")),
        *(("Part-time Barista", u) for u in ("Made coffee for customers", "Weekends only", "Barista duties")),
        *(("Part-time Barista", u) for u in ("Night shifts", "Online")),
        # A course, a sale or a portfolio held at a weekend or for a season.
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
    # Employers above their dates: a sub-heading over a project or a side job is none of its employer.
    for heading, title in (
        *((h, "Payments revamp") for h in ("Selected projects", "Highlights", "Personal project")),
        *(("Open source", "Payments revamp"), ("Notable work", "Payments revamp")),
        *(("Part-time Work", "Part-time Barista"), ("Freelance Work", "Freelance Photographer")),
    ):
        text = (
            "Experience\nContoh Apps\nSoftware Engineer II | 01/2019 \u2013 Present\n- Built things.\n"
            f"{heading}\n{title} | 06/2020 \u2013 12/2021\n- Built it.\n"
        )
        got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
        assert got == [("Software Engineer II", "Contoh Apps")], (heading, got)
    # When, how, for whom or where the side job was done, written as a name.
    holder = "Aina Rahman\naina@example.com | 012-345 6789\nExperience\n" + job.removeprefix("Experience\n")
    for under in (
        *("Weekends Only", "Night Shift", "Evening Shift", "Weekend Shifts", "Work From Home", "Remote Work"),
        *("While Studying", "Alongside Full-time Role", "Same Period", "Concurrent Role", "Not Applicable"),
        *(
            "Ad Hoc",
            "Contract Basis",
            "Freelance Basis",
            "Various Clients",
            "Private Clients",
            "Own Business",
        ),
        *("Family Business", "Home Based", "Gig Work", "Bangsar South", "Jalan Ampang", "Petaling Street"),
        *("Mid Valley Megamall", "Pasar Malam", "Corporate Events", "Multiple Brands", "Online Platform"),
        *("Weddings & Parties", "Klang Valley", "Evenings And Weekends", "Roadshows", "Supermarkets"),
    ):
        for title in ("Part-time Barista", "Freelance Photographer", "Weekend Promoter"):
            text = f"{holder}{title} | 06/2020 \u2013 12/2021\n{under}\n- Did it.\n"
            got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
            assert got == [("Software Engineer II", "Contoh Apps")], (title, under, got)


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
    # Review of the fix above: other roles in a vendor's programme, and work done for it under
    # contract, keep the vendor for their employer, as before; so does a role whose title is not
    # read ("Campus Ambassador": a campus is a school's word).
    cv = "Aina Rahman\naina@example.com | 012-345 6789\nExperience\n"
    main = "Senior Software Engineer | Contoh Sdn Bhd | 01/2019 \u2013 Present\n- Built it.\n"
    for title, vendor in (
        *(("Microsoft MVP", "Azure"), ("AWS Hero", "AWS"), ("Docker Captain", "Docker"), ("GDE", "Flutter")),
        *(("Flutter GDE", "Flutter"), ("Content Creator", "Figma"), ("Hackathon Judge", "AWS")),
        *(("Committer", "Kafka"), ("PMC Member", "Airflow"), ("Core Team Member", "Laravel")),
        *(
            ("Unity Insider", "Unity"),
            ("Course Creator", "Unity"),
            ("Contractor", "AWS"),
            ("Freelance", "Figma"),
        ),
        *(
            ("Part-time", "Unity"),
            ("Contract", "Tableau"),
            ("Founding Member", "Supabase"),
            ("Reviewer", "Swift"),
        ),
        *(("Annotator", "Python"), ("Hero", "AWS"), ("Captain", "Docker"), ("Community Hero", "AWS")),
        *(("Freelance Content", "Figma"), ("Campus Ambassador", "AWS")),
        # A longer official title, a "co-" one, or another programme or contract role.
        *(("Microsoft Learn Student Ambassador", "Azure"), ("AWS Cloud Club Captain", "AWS")),
        *(("Co-organizer", "React"), ("Subcontractor", "AWS"), ("Meetup Host", "Docker")),
        *(("Developer Relations", "Firebase"), ("Course Author", "Unity"), ("Apprentice", "Docker")),
    ):
        kept: tuple[str | None, str] = (None if title == "Campus Ambassador" else title, vendor)
        for sep in (" | ", " \u00b7 ", " \u2014 "):
            text = f"{cv}{main}{title}{sep}{vendor}{sep}06/2025 \u2013 Present\n- Did it.\n"
            got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
            assert got == [("Senior Software Engineer", "Contoh Sdn Bhd"), kept], (title, sep, got)
    text = f"{cv}{main}Contractor at AWS \u00b7 06/2025 \u2013 Present\n- Did it.\n"
    got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
    assert got == [("Senior Software Engineer", "Contoh Sdn Bhd"), ("Contractor", "AWS")], got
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
