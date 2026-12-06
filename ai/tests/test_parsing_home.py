"""Names, places and nationality from CVs written as seen in real recruiting
(the layouts copy real CVs read wrongly before; every name, number and
employer here is invented)."""

from __future__ import annotations

from hiringplug_ai.parsing import parse_cv
from hiringplug_ai.parsing.layout import read_lines
from hiringplug_ai.parsing.names import _keeps_using

from .test_parsing import v

SKILLS_DBA = "\n".join(
    [
        "Arunkumar Selvaraj",
        "E-Mail: arun_dbstar@example.com",
        "Mobile: +919800000001.",
        "Professional Summary:",
        "• 16+ Years of work experience in Sybase Database Administration.",
        "• Build-in the complete setup of Sybase HA and HADR environment.",
        "• Having Knowledge in Sybase IQ",
        "Technology Skills:",
        "Database | Sybase ASE 15.x, Sybase Replication 15.x",
        "Sybase Utilities",
        "Oracle Utilities",
        "Sybase Central, TSQL, ISQL, BCP",
        "• Sybase Certified Professional in ASE 15.0.",
        "• Sybase Replication Server (RS) 15.0.1 Certified Professional.",
        "Academic Information:",
        "Master of Computer Application - 2007, IGNOU, India",
        "Bachelor of Computer Science - 2002, Coimbatore, India",
    ]
)


def test_a_skill_in_the_file_name_is_not_the_name() -> None:
    # "Arun_SAP_SYBASE-DBA.docx": Sybase is what the CV is about, not who.
    assert v(parse_cv(SKILLS_DBA, file_name="Arun_SAP_SYBASE-DBA.docx").fullName) == "Arunkumar Selvaraj"
    no_email = SKILLS_DBA.replace("E-Mail: arun_dbstar@example.com\n", "")
    assert v(parse_cv(no_email, file_name="CV_SYBASE_DBA.docx").fullName) == "Arunkumar Selvaraj"


def test_a_name_shortened_in_the_email_or_file_backs_the_whole_name() -> None:
    text = "Profile\nTechnical Lead\nKarthikeyan Rajan\nSenior DBA\n"
    assert v(parse_cv(text + "karthi.r@example.com\n").fullName) == "Karthikeyan Rajan"
    assert v(parse_cv(text, file_name="Karthik CV.pdf").fullName) == "Karthikeyan Rajan"


VINOD_LIKE = "\n".join(
    [
        "Ravi Patil",
        "Senior Database Administrator (Sybase ASE / PostgreSQL)",
        "Pune, Maharashtra, India | 9800000002 | ravi.patil@example.com | linkedin.com/in/ravipatil",
        "Summary",
        "Senior Database Administrator with 14+ years of experience.",
        "Professional Experience",
        "Contoh Consultancy Services \u2013 Technical Lead Dec 2020 \u2013 Present",
        "Pune, India",
        "Education",
        "Master of Computer Applications (MCA) \u2013 Pune University 2010 \u2013 2013",
    ]
)


def test_the_place_among_the_contacts_line_is_the_location() -> None:
    p = parse_cv(VINOD_LIKE)
    assert v(p.location) == "Maharashtra, India"
    assert v(p.residenceCountry) == "IN"
    assert v(p.phone) == "9800000002"  # without its country code: the app reads it in India


def test_a_headline_among_the_contacts_is_not_the_location() -> None:
    # Review of 1.127: "Regional Manager, Grab Singapore" names a country after a
    # comma, but it is a title and an employer, not where she lives.
    contacts = "aina@example.com | 012-345 6789"
    for top in (
        f"Regional Manager, Contoh Singapore | {contacts}",
        f"Regional Manager, Contoh Singapore\n{contacts}",
    ):
        assert v(parse_cv(f"Aina Rahman\n{top}\n").location) is None, top
    # An address with a title word in it is an address all the same.
    office = "Damansara Commercial Centre, 47810 Petaling Jaya, Selangor, Malaysia"
    assert v(parse_cv(f"Aina Rahman\n{office} | {contacts}\n").location) == "Selangor, Malaysia"
    # Review of 1.137: a title and then only places is the title and where she
    # is, read from the places alone.
    kl, pj = "Kuala Lumpur, Malaysia", "Petaling Jaya, Selangor, Malaysia"
    for top, place in (
        (f"Data Analyst, {kl} | {contacts}", kl),
        (f"Senior Software Engineer, {pj}\n{contacts}", "Selangor, Malaysia"),
        (f"India Sales Manager, {kl} | {contacts}", kl),
    ):
        p = parse_cv(f"Aina Rahman\n{top}\n")
        assert v(p.location) == place, top
        assert p.location is not None
        assert p.location.quote in (kl, pj), top  # without the title
        assert v(p.residenceCountry) == "MY", top  # not India, from the title
    # Review of the fix above: places HyPlug does not know before the last are
    # where she is all the same, and so is a title's field before them; a firm is not.
    for top, place, code in (
        ("Nurse, Pune, Maharashtra, India", "Maharashtra, India", "IN"),
        ("Software Engineer, Bengaluru, Karnataka, India", "Karnataka, India", "IN"),
        ("Data Analyst, Hyderabad, Telangana, India", "Telangana, India", "IN"),
        ("Engineer, Gurgaon, Haryana, India", "Haryana, India", "IN"),
        ("Engineer, Makati City, Philippines", "Makati City, Philippines", "PH"),
        ("Engineer, Tampines, Singapore", "Tampines, Singapore", "SG"),
        ("Data Analyst, Bangsar South, Kuala Lumpur, Malaysia", "Kuala Lumpur, Malaysia", "MY"),
        ("Manager, Operations, Bangsar South, Kuala Lumpur, Malaysia", "Kuala Lumpur, Malaysia", "MY"),
    ):
        p = parse_cv(f"Vinod Kumar\n{top} | vinod@example.com | 98604 70944\n")
        assert (v(p.location), v(p.residenceCountry)) == (place, code), top
        assert p.location is not None
        assert p.location.quote == top.split(", ", 1)[1].removeprefix("Operations, "), top
    firm = parse_cv("Vinod Kumar\nManager, Contoh Sdn Bhd, Malaysia | vinod@example.com | 98604 70944\n")
    assert (v(firm.location), v(firm.residenceCountry)) == (None, "MY")


def test_an_address_with_a_titles_word_and_no_postcode_is_the_location() -> None:
    # Review of the fix above: "Commercial", "Head" and other title words name
    # places too; only a piece that starts with a title is a headline.
    contacts = "aina@example.com | 012-345 6789"
    places = {
        "Subang Commercial Square, Subang Jaya, Selangor, Malaysia": "Selangor, Malaysia",
        "Damansara Commercial Centre, Petaling Jaya, Malaysia": "Petaling Jaya, Malaysia",
        "Head Street, George Town, Penang, Malaysia": "Penang, Malaysia",
    }
    for address, place in places.items():
        for top in (f"{address} | {contacts}", f"{address}\n{contacts}"):
            assert v(parse_cv(f"Aina Rahman\n{top}\n").location) == place, top
    headline = f"Senior Software Engineer at Contoh, Singapore | {contacts}"
    assert v(parse_cv(f"Aina Rahman\n{headline}\n").location) is None


def test_nationality_from_a_cv_all_in_one_country() -> None:
    # Lives, worked and studied in India; no nationality written: Indian.
    p = parse_cv(VINOD_LIKE)
    assert v(p.nationality) == "IN"
    assert p.nationality is not None
    assert p.nationality.quote == "India"
    assert v(parse_cv(SKILLS_DBA).nationality) == "IN"  # the +91 number and two Indian schools


def test_no_nationality_is_guessed_when_the_cv_names_another_country_or_says_little() -> None:
    # Lives in Malaysia, studied in India: could be either.
    expat = VINOD_LIKE.replace("Pune, Maharashtra, India |", "Petaling Jaya, Selangor, Malaysia |")
    assert v(parse_cv(expat).residenceCountry) == "MY"
    assert v(parse_cv(expat).nationality) is None
    abroad = VINOD_LIKE + "\nData Engineer, Contoh Pte Ltd, Singapore 2008 \u2013 2010"
    assert v(parse_cv(abroad).nationality) is None
    # A Singapore number on an Indian CV.
    assert v(parse_cv(VINOD_LIKE.replace("9800000002", "+65 9123 4567")).nationality) is None
    # Named once only: too little to go on.
    once = "Ravi Patil\nPune, Maharashtra, India | ravi.patil@example.com\nSummary\nA DBA.\n"
    assert v(parse_cv(once).nationality) is None
    # Stated: as written, not guessed.
    stated = VINOD_LIKE + "\nNationality: Malaysian"
    assert v(parse_cv(stated).nationality) == "MY"


def test_a_name_written_a_word_to_a_line_is_both_words() -> None:
    # "Shrishail" over "Patil" at the top of a PDF: the whole name, not its first word.
    text = "Ramesh\nKulkarni\n+91-9800000003\nkulkarniramesh@example.com\nPune, India 411057\nEXPERIENCE\n"
    p = parse_cv(text)
    assert v(p.fullName) == "Ramesh Kulkarni"
    assert p.fullName is not None
    assert p.fullName.quote == "Ramesh Kulkarni"  # the two lines, as the app finds them in the CV
    # A heading under a one-word line is not a surname.
    assert v(parse_cv("Ramesh\nEXPERIENCE\nkulkarniramesh@example.com\n").fullName) == "Ramesh"


def test_a_word_under_a_first_name_is_its_surname_only_when_it_is_one() -> None:
    # Review of 1.126.1: a place, a nationality or an ordinary word under a one-word
    # name is not the surname.
    for under in ("Bangalore", "Malaysian", "India", "Overview", "Certified"):
        assert v(parse_cv(f"Ramesh\n{under}\n+91-9800000003\nramesh.k@example.com\n").fullName) == "Ramesh", (
            under
        )
    # An ordinary word that the email backs is the surname all the same.
    assert (
        v(parse_cv("Wei Ling\nYoung\nweiling.young@example.com\n").fullName) == "Wei Ling"
    )  # two words above: not one per line
    assert v(parse_cv("Mei\nYoung\nmei.young@example.com\n").fullName) == "Mei Young"


def test_a_file_name_word_is_the_subject_only_when_the_cv_uses_that_word() -> None:
    # "sam" is not the subject of a CV that says "sample" and "same" often; "sybase" is of one that says it.
    sample = read_lines("\n".join(f"Prepared the {w} reports." for w in ("sample", "same", "samples") * 3))
    assert not _keeps_using("sam", sample)
    sybase = read_lines("\n".join(f"Ran Sybase {n} upgrades." for n in range(8)))
    assert _keeps_using("sybase", sybase)


def test_no_nationality_is_guessed_when_the_cv_names_another_country_in_other_words() -> None:
    # Review of 1.124.0: an abbreviation, a city abroad or a phone code from elsewhere.
    base = "John Tan\nKuala Lumpur, Malaysia | 012-345 6789\nABC Sdn Bhd, Petaling Jaya 2018 - 2024\n"
    assert (
        v(parse_cv(base + "Contoh Sdn Bhd, Shah Alam 2014 - 2018\n").nationality) == "MY"
    )  # all in Malaysia
    for elsewhere in (
        "BSc, University of Leeds, UK",
        "Emirates Contoh, Dubai 2015 - 2019",
        "Mobile (home): +966 50 123 4567",
    ):
        assert v(parse_cv(base + elsewhere + "\n").nationality) is None, elsewhere


PROJECTS_UNDER_A_JOB = "\n".join(
    [
        "Arif Rahman",
        "Kuala Lumpur, Malaysia · +60 12-000 0004 · arif@example.com",
        "Experience",
        "Senior Android Developer, Mobile Platform — Contoh Apps, Kuala Lumpur · 07/2024 \u2013 Present",
        "AI products: ChatBuddy and LearnBuddy (React Native, Expo, TypeScript) · 06/2026 \u2013 Present",
        "Led a three-person mobile squad on two AI companion apps.",
        "AI developer tooling · 2025 \u2013 Present",
        "Created a CLI that lets agents drive emulators.",
        "Contoh Apps Android app (Kotlin, Compose) · 07/2024 \u2013 06/2026",
        "Built the audio engine.",
        "Android Engineer — Maju Tech, Singapore · 10/2020 \u2013 04/2024",
        "Built the dashboard.",
        "Earlier roles",
        "Sampel Labs, India (2015 \u2013 2016): built the chat app on XMPP.",
        "Education",
        "BSc Computer Science, Universiti Contoh (2014)",
    ]
)


def test_projects_under_a_job_are_not_jobs() -> None:
    # Review of a real CV: projects dated inside a job (no role, no employer of their
    # own) read as jobs, and the latest made the current title "AI products: ..." at "Expo".
    jobs_found = parse_cv(PROJECTS_UNDER_A_JOB).experience
    got = [(v(j.title), v(j.company)) for j in jobs_found]
    assert got == [
        ("Senior Android Developer, Mobile Platform", "Contoh Apps"),
        ("Android Engineer", "Maju Tech"),
        (None, "Sampel Labs"),  # "Name, Place (dates): what they did": the employer
    ]
    assert jobs_found[0].current


def test_a_role_held_inside_a_job_stays_a_job() -> None:
    # Promoted within the same employer: dated inside it, but a role.
    text = (
        "Experience\nHead of Finance — Contoh Berhad, Kuala Lumpur · 01/2018 \u2013 Present\n"
        "Finance Manager · 01/2018 \u2013 12/2020\nLed the close.\n"
    )
    titles = [v(j.title) for j in parse_cv(text).experience]
    assert titles == ["Head of Finance", "Finance Manager"]


def test_no_nationality_is_guessed_when_the_cv_states_one_or_another_status() -> None:
    # Review of 1.127: a nationality HyPlug has no demonym for, or a resident's or
    # pass holder's status, is not the country the person lives in.
    base = (
        "John Tan\nKuala Lumpur, Malaysia | 012-345 6789\n"
        "ABC Sdn Bhd, Petaling Jaya 2018 - 2024\nContoh Sdn Bhd, Shah Alam 2014 - 2018\n"
    )
    assert v(parse_cv(base).nationality) == "MY"
    for said in (
        "Nationality: German",
        "Nationality: Nigerian",
        "Citizenship: Canadian",
        "Nationality: Others",
        "Permanent Resident of Malaysia",
        "Malaysian PR",
        "Status: PR",
        "Employment Pass (Malaysia)",
        "Work permit holder",
        "Visa status: Dependant Pass",
        "Dependant's Pass",
        "EP holder",
        "MY PR",
        "PR (Malaysia)",
    ):
        assert v(parse_cv(base + said + "\n").nationality) is None, said
    singapore = (
        "Wei Ling Tan\nSingapore | +65 9123 4567\n"
        "ABC Pte Ltd, Singapore 2018 - 2024\nContoh Pte Ltd, Singapore 2014 - 2018\n"
    )
    assert v(parse_cv(singapore).nationality) == "SG"
    for said in ("S Pass holder", "S-Pass", "SG PR", "Dependant\u2019s Pass"):
        assert v(parse_cv(singapore + said + "\n").nationality) is None, said
    # Words that only look like one ("PR" in public relations): still all in Malaysia.
    for said in (
        "Ran PR campaigns for clients",
        "PR Executive at ABC Sdn Bhd",
        "PR & Communications Lead",
        "Public Relations (PR)",
    ):
        assert v(parse_cv(base + said + "\n").nationality) == "MY", said


def test_a_stated_residents_status_is_no_nationality() -> None:
    # Review of 1.137: "Singapore PR" after a nationality label is where she
    # lives, not her nationality; one stated beside it is hers all the same.
    singapore = (
        "Wei Ling Tan\nSingapore | +65 9123 4567\n"
        "ABC Pte Ltd, Singapore 2018 - 2024\nContoh Pte Ltd, Singapore 2014 - 2018\n"
    )
    for said in (
        "Nationality: Singapore PR",
        "Citizenship: Singapore Permanent Resident",
        "Nationality: Singapore (PR)",
        "Citizenship: Singapore EP holder",
        "Nationality: Singapore - PR",
        "Nationality: Singapore S Pass",
    ):
        assert v(parse_cv(singapore + said + "\n").nationality) is None, said
    for said, code in (
        ("Nationality: Malaysian (Singapore PR)", "MY"),
        ("Nationality: Indian, Singapore Permanent Resident", "IN"),
        ("Nationality: Singaporean", "SG"),
        ("Nationality: Singapore Citizen", "SG"),
    ):
        assert v(parse_cv(singapore + said + "\n").nationality) == code, said
    # Review of the fix above: a people's name is theirs, whatever pass or residence
    # follows; so is a country's name before a pass set apart or a residence
    # elsewhere; and a status in the next field (a tab, a column's spaces) is no part of it.
    for code, said in (
        *(("IN", "Indian (EP holder)"), ("IN", "Indian (Employment Pass holder)"), ("IN", "Indian EP")),
        *(("IN", "Indian - Employment Pass"), ("IN", "Indian S Pass"), ("IN", "Indian (Dependant Pass)")),
        *(("PH", "Filipino (S Pass)"), ("PH", "Filipino - S Pass"), ("MY", "Malaysian Work Permit")),
        *(("MY", "Malaysian Permanent Resident of Singapore"), ("IN", "Indian    Work Pass: EP")),
        *(("IN", "Indian    Visa Status: Employment Pass"), ("MY", "Malaysian    Visa Status: Singapore PR")),
        *(("MY", "Malaysian\tVisa Status: Singapore PR"), ("MY", "Malaysia    Visa Status: Singapore PR")),
        *(("IN", "India (EP holder)"), ("IN", "India (PR of Singapore)"), ("IN", "India\tWork Pass: EP")),
    ):
        assert v(parse_cv(f"{singapore}Nationality: {said}\n").nationality) == code, said


def test_a_role_or_a_side_job_dated_inside_a_job_stays_a_job() -> None:
    # Review of 1.127: a title with a level, a hyphen or a dash, or a job at an
    # employer of its own, under a current role, is no project.
    head = "Experience\nEngineering Manager — Contoh Apps · 01/2019 \u2013 Present\n"
    for title in (
        "Software Engineer III",
        "Senior Software Engineer 2",
        "Co-founder",
        "SVP",
        "Senior Manager - Operations",
    ):
        text = head + f"{title} · 01/2019 \u2013 12/2021\n"  # no employer written: the title says it
        titles = [v(j.title) for j in parse_cv(text).experience]
        assert len(titles) == 2, (title, titles)
    same = head + "Software Engineer III — Contoh Apps · 01/2019 \u2013 12/2021\n"
    assert [v(j.company) for j in parse_cv(same).experience] == ["Contoh Apps", "Contoh Apps"]
    for side in (
        "Barista — Kopi Sampel · 06/2020 \u2013 12/2021",
        "Barista at Kopi Sampel · 06/2020 \u2013 12/2021",
        "Kopi Sampel, Kuala Lumpur · 06/2020 \u2013 12/2021\nBarista",
    ):
        assert [(v(j.title), v(j.company)) for j in parse_cv(f"{head}{side}\n").experience] == [
            ("Engineering Manager", "Contoh Apps"),
            ("Barista", "Kopi Sampel"),
        ], side


def test_a_project_takes_no_employer_from_a_list_or_a_line_nearby() -> None:
    # Review of the fix above: a project's "employer" split off its list of
    # products, or read from the tech stack or the duty under it, is none of its own.
    head = (
        "Experience\n"
        "Senior Android Developer, Mobile Platform — Contoh Apps, Kuala Lumpur · 07/2024 \u2013 Present\n"
    )
    for project in (
        "AI products: ChatBuddy, LearnBuddy · 06/2026 \u2013 Present\nLed a three-person squad.",
        "AI developer tooling · 2025 \u2013 Present\nKotlin, Compose\nCreated a CLI.",
        "AI developer tooling · 2025 \u2013 Present\nTech: React Native, Expo\nCreated a CLI.",
        "Payments revamp · 2025 \u2013 Present\nBuilt it.",
        "ChatBuddy app (React Native) · 2025 \u2013 Present\nBuilt it.",
        "Data platform at scale · 2025 \u2013 Present\nBuilt it.",
    ):
        got = [(v(j.title), v(j.company)) for j in parse_cv(f"{head}{project}\n").experience]
        assert got == [("Senior Android Developer, Mobile Platform", "Contoh Apps")], (project, got)


def test_a_project_takes_no_employer_from_its_job_or_a_stack_set_apart() -> None:
    # Final review of the fix above: the employer of the job a project is
    # dated inside, on the line under that job's title, is not the project's
    # own; nor is a tech stack set apart on the project's dated line.
    under = (
        "Experience\nSenior Android Developer{dates}\nContoh Apps, Kuala Lumpur\n{project}\n"
        "- Built the new checkout.\n"
    )
    for dates, project, title in (
        (" | 07/2024 \u2013 Present", "Payments revamp | 2025 \u2013 Present", "Senior Android Developer"),
        (
            ", Mobile Platform · 07/2024 \u2013 Present",
            "AI products: ChatBuddy and LearnBuddy (React Native, Expo, TypeScript) · 06/2026 \u2013 Present",
            "Senior Android Developer, Mobile Platform",
        ),
    ):
        got = [
            (v(j.title), v(j.company))
            for j in parse_cv(under.format(dates=dates, project=project)).experience
        ]
        assert got == [(title, "Contoh Apps")], (project, got)
    head = "Experience\nSenior iOS Developer — Mindvalley · 07/2024 \u2013 Present\n"
    for project in (
        "AI products: BlinkLife · React Native, Expo, TypeScript · 06/2026 \u2013 Present",
        "BlinkLife — React Native, Expo · 06/2026 \u2013 Present",
        "ChatBuddy | React Native, Expo | 06/2026 \u2013 Present",
    ):
        got = [(v(j.title), v(j.company)) for j in parse_cv(f"{head}{project}\nBuilt it.\n").experience]
        assert got == [("Senior iOS Developer", "Mindvalley")], (project, got)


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
    weekend = (
        f"Experience\nSoftware Engineer II | 01/2019 \u2013 Present\nContoh Apps\n- Built things.\n{side}"
    )
    got = [(v(j.title), v(j.company)) for j in parse_cv(weekend.replace("Part-time", "Weekend")).experience]
    assert got == [("Software Engineer II", "Contoh Apps"), ("Weekend Barista", "Kopi Sampel")]
    # A project's stack, duty, place, tagline, link, figure or label, or the job's own
    # employer, under it is still none of its own (review of the fix above: only a side
    # job's title, "Part-time Barista", takes the name under it).
    job = "Experience\nSoftware Engineer II | 01/2019 \u2013 Present\nContoh Apps\n- Built things.\n"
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
    # Review of the fix above: one with a version, a bracket or a "+", or one the
    # list above missed, is no employer either; nor is one of the CV's own skills.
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
    for project in (
        "ChatBuddy | Hasura | 06/2025 \u2013 Present",
        "ChatBuddy \u2014 Hasura 2 + Swift \u00b7 06/2025 \u2013 Present",
    ):
        text = f"{head}{project}\nBuilt it.\nSkills\nSwift (Advanced), Hasura, Supabase\n"
        got = [(v(j.title), v(j.company)) for j in parse_cv(text).experience]
        assert got == [("Senior iOS Developer", "Mindvalley")], (project, got)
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
    ):
        got = [(v(j.title), v(j.company)) for j in parse_cv(f"{head}{side}\nMade coffee.\n").experience]
        assert got == [("Senior iOS Developer", "Mindvalley"), ("Barista", "Kopi Sampel")], (side, got)
