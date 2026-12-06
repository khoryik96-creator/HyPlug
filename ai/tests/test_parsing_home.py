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


def test_a_title_then_a_town_and_its_country_is_the_location_when_no_address_is_given() -> None:
    # Review of 1.137: a title, then a town or state and its country, every
    # part a place HyPlug knows, is where she is: read from the places alone.
    contacts = "aina@example.com | 012-345 6789"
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
    # The towns and states of the countries HyPlug serves are places all the same.
    for top, place, code in (
        ("Nurse, Pune, Maharashtra, India", "Maharashtra, India", "IN"),
        ("Software Engineer, Bengaluru, Karnataka, India", "Karnataka, India", "IN"),
        ("Data Analyst, Hyderabad, Telangana, India", "Telangana, India", "IN"),
        ("Engineer, Gurgaon, Haryana, India", "Haryana, India", "IN"),
        ("Engineer, Makati City, Philippines", "Makati City, Philippines", "PH"),
        ("Engineer, Tampines, Singapore", "Tampines, Singapore", "SG"),
        ("Data Analyst, Bangsar South, Kuala Lumpur, Malaysia", "Kuala Lumpur, Malaysia", "MY"),
        ("Engineer, Chennai, Tamil Nadu, India", "Tamil Nadu, India", "IN"),
        ("Engineer, Quezon City, Metro Manila, Philippines", "Metro Manila, Philippines", "PH"),
        ("Engineer, Jurong West, Singapore", "Jurong West, Singapore", "SG"),
        ("Engineer, Surabaya, Indonesia", "Surabaya, Indonesia", "ID"),
        ("Engineer, Jakarta Selatan, Indonesia", "Jakarta Selatan, Indonesia", "ID"),
        ("Engineer, Bukit Jalil, Kuala Lumpur, Malaysia", "Kuala Lumpur, Malaysia", "MY"),
    ):
        p = parse_cv(f"Vinod Kumar\n{top} | vinod@example.com | 98604 70944\n")
        assert (v(p.location), v(p.residenceCountry)) == (place, code), top
        assert p.location is not None
        assert p.location.quote == top.split(", ", 1)[1], top
    # As before: a title with a country alone is no location (often the market
    # she covers), nor is one with a part that is no place HyPlug knows: an
    # employer, a wish, a field, a skill, a people's name, a status, a region
    # or a second country.
    wishes = (
        "Software Engineer, Relocating to Singapore, Malaysia",
        "Software Engineer, Open to relocate, Singapore",
        "Software Engineer, Seeking roles in Singapore, Malaysia",
    )
    for top in (
        *("Head of Sales, Singapore", "Country Manager, Indonesia", "Data Analyst, Malaysia"),
        *wishes,
        *("Manager, Contoh Sdn Bhd, Malaysia", "Engineer, Grab, Singapore"),
        "Engineer at Contoh, Pune, India",
        *("Data Scientist, Machine Learning, Singapore", "Consultant, SAP FICO, Malaysia"),
        *("Engineer, Java, Malaysia", "Designer, UI/UX, Malaysia", "Engineer, Malaysian, Singapore"),
        *("Engineer, PR, Singapore", "Engineer, Indian national, Singapore", "Engineer, Female, Malaysia"),
        *("Manager, Operations, Kuala Lumpur, Malaysia", "Head of Sales, APAC, Singapore"),
        *("Engineer, Remote, Malaysia", "Regional Manager, Singapore & Malaysia"),
        *("Engineer, Singapore, Malaysia", "Engineer, Kuala Lumpur Malaysia"),
    ):
        assert v(parse_cv(f"Vinod Kumar\n{top} | vinod@example.com | 98604 70944\n").location) is None, top
    job = "Experience\nEngineer | Contoh Sdn Bhd | 2019 \u2013 Present\n"
    for top in wishes:  # nor where she lives: that is where she would like to work
        p = parse_cv(f"Vinod Kumar\n{top} | vinod@example.com | 98604 70944\n")
        assert v(p.residenceCountry) is None, top
        p = parse_cv(f"Aina Rahman\n{top}\n{contacts}\n{job}")
        assert (v(p.location), v(p.residenceCountry)) == (None, "MY"), top
    # An address anywhere in the header is where she lives, whatever the title says.
    mobile = "aina@example.com | +60 12-345 6789"
    for top in ("Head of Sales, Singapore", "Country Manager, Indonesia", "Engineer, Tampines, Singapore"):
        for header in (f"{top}\n{mobile}\n{pj}", f"{top}\n{pj} | {mobile}", f"{mobile} | {pj}\n{top}"):
            p = parse_cv(f"Aina Rahman\n{header}\n{job}")
            assert (v(p.location), v(p.residenceCountry)) == ("Selangor, Malaysia", "MY"), header
    for address in ("No 12, Jalan Contoh 3/4, 47810 Petaling Jaya", "Jalan Contoh 3, Petaling Jaya"):
        p = parse_cv(f"Aina Rahman\nEngineer, Tampines, Singapore\n{contacts}\n{address}\n{job}")
        assert v(p.location) is None, address  # her address, though HyPlug cannot place it
    # Nor is a job's line near the top: it has dates, or it is in the work history.
    for line in (
        "Data Analyst, Kontoh, Jakarta, Indonesia | 2016 \u2013 2018",
        "Data Analyst, Jakarta, Indonesia | 2016 \u2013 2018",
        "Data Analyst, Kuala Lumpur, Malaysia",
    ):
        p = parse_cv(f"Aina Rahman\n{contacts}\nExperience\n{line}\n- Built things.\n")
        assert v(p.location) is None, line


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
    # Review of 1.137: a country's name and then a residence there, with nothing
    # more in the field, is where she lives, not her nationality.
    singapore = (
        "Wei Ling Tan\nSingapore | +65 9123 4567\n"
        "ABC Pte Ltd, Singapore 2018 - 2024\nContoh Pte Ltd, Singapore 2014 - 2018\n"
    )
    for said in (
        *("Nationality: Singapore PR", "Citizenship: Singapore Permanent Resident"),
        *("Nationality: Singapore (PR)", "Nationality: Singapore [PR]", "Nationality: Singapore P.R."),
        *("Nationality: Singapore P.R", "Nationality: Singapore PR holder", "NATIONALITY: SINGAPORE PR"),
        *(
            "Citizenship: Singapore (Permanent Resident holder)",
            "Nationality: Singapore PR    Gender: Female",
        ),
        *("Nationality: India PR", "Nationality: Malaysia PR", "Nationality: Indonesia (PR)"),
        "Nationality: Philippines PR",
    ):
        assert v(parse_cv(singapore + said + "\n").nationality) is None, said
    p = parse_cv(singapore + "Nationality: Singapore PR\nCitizenship: Malaysian\n")
    assert p.nationality is not None
    assert (p.nationality.value, p.nationality.quote) == ("MY", "Citizenship: Malaysian")
    # As before: a people's name is theirs, whatever pass or residence follows;
    # so is a country's name before a pass, a permit or a visa (held by its
    # national), a residence set apart by a comma or a slash, or one said to be
    # elsewhere; a status in the next field (a tab, a column's spaces) is no
    # part of it; and "China P.R." is the People's Republic.
    for code, said in (
        *(("MY", "Malaysian (Singapore PR)"), ("IN", "Indian, Singapore Permanent Resident")),
        *(("SG", "Singaporean"), ("SG", "Singapore Citizen"), ("MY", "Malaysian PR")),
        *(("IN", "Indian (EP holder)"), ("IN", "Indian EP"), ("IN", "Indian - Employment Pass")),
        *(("IN", "Indian S Pass"), ("IN", "Indian (Dependant Pass)"), ("PH", "Filipino (S Pass)")),
        *(("PH", "Filipino - S Pass"), ("MY", "Malaysian Work Permit")),
        *(("MY", "Malaysian Permanent Resident of Singapore"), ("IN", "Indian    Work Pass: EP")),
        *(("IN", "Indian    Visa Status: Employment Pass"), ("MY", "Malaysian    Visa Status: Singapore PR")),
        *(("MY", "Malaysian\tVisa Status: Singapore PR"), ("MY", "Malaysia    Visa Status: Singapore PR")),
        *(("IN", "India (EP holder)"), ("IN", "India (PR of Singapore)"), ("IN", "India\tWork Pass: EP")),
        *(("IN", "India S Pass"), ("IN", "India EP holder"), ("IN", "India Employment Pass")),
        *(("IN", "India Work Pass"), ("IN", "India Dependant Pass"), ("PH", "Philippines S Pass")),
        *(("PH", "Philippines S Pass holder"), ("CN", "China Work Permit")),
        *(("ID", "Indonesia Work Permit holder"), ("MY", "Malaysia, PR (Singapore)")),
        *(
            ("MY", "Malaysia, PR Singapore"),
            ("IN", "India / PR Singapore"),
            ("MY", "Malaysia / PR Singapore"),
        ),
        *(("IN", "India, PR (Singapore)"), ("PH", "Philippines, PR Singapore")),
        *(("MY", "Malaysia, Permanent Resident of Singapore"), ("IN", "India PR of Singapore")),
        *(("IN", "India PR in Singapore"), ("CN", "China P.R."), ("CN", "China (P.R.)")),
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
