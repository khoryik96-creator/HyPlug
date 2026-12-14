"""Where a candidate lives when the header gives a title and then its town
and country ("Data Analyst, Kuala Lumpur, Malaysia"), not where she would
like to work. Every name, number and employer here is invented."""

from __future__ import annotations

from hiringplug_ai.parsing import parse_cv

from .test_parsing import v


def test_a_title_then_a_town_and_its_country_is_the_location_when_no_address_is_given() -> None:
    # Review of 1.137: a title, then a town or state and its country, every
    # part a place HyPlug knows, is where she is: read from the places alone.
    contacts = "aina@example.com | 012-345 6789"
    kl, pj = "Kuala Lumpur, Malaysia", "Petaling Jaya, Selangor, Malaysia"
    for top, place in (
        (f"Data Analyst, {kl} | {contacts}", kl),
        (f"Senior Software Engineer, {pj}\n{contacts}", "Petaling Jaya, Selangor, Malaysia"),
        (f"India Sales Manager, {kl} | {contacts}", kl),
    ):
        p = parse_cv(f"Aina Rahman\n{top}\n")
        assert v(p.location) == place, top
        assert p.location is not None
        assert p.location.quote in (kl, pj), top  # without the title
        assert v(p.residenceCountry) == "MY", top  # not India, from the title
    # The towns and states of the countries HyPlug serves are places all the same.
    for top, place, code in (
        ("Nurse, Pune, Maharashtra, India", "Pune, Maharashtra, India", "IN"),
        ("Software Engineer, Bengaluru, Karnataka, India", "Bengaluru, Karnataka, India", "IN"),
        ("Data Analyst, Hyderabad, Telangana, India", "Hyderabad, Telangana, India", "IN"),
        ("Engineer, Gurgaon, Haryana, India", "Gurgaon, Haryana, India", "IN"),
        ("Engineer, Makati City, Philippines", "Makati City, Philippines", "PH"),
        ("Engineer, Tampines, Singapore", "Tampines, Singapore", "SG"),
        (
            "Data Analyst, Bangsar South, Kuala Lumpur, Malaysia",
            "Bangsar South, Kuala Lumpur, Malaysia",
            "MY",
        ),
        ("Engineer, Chennai, Tamil Nadu, India", "Chennai, Tamil Nadu, India", "IN"),
        ("Engineer, Quezon City, Metro Manila, Philippines", "Quezon City, Metro Manila, Philippines", "PH"),
        ("Engineer, Jurong West, Singapore", "Jurong West, Singapore", "SG"),
        ("Engineer, Surabaya, Indonesia", "Surabaya, Indonesia", "ID"),
        ("Engineer, Jakarta Selatan, Indonesia", "Jakarta Selatan, Indonesia", "ID"),
        ("Engineer, Bukit Jalil, Kuala Lumpur, Malaysia", "Bukit Jalil, Kuala Lumpur, Malaysia", "MY"),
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
            assert (v(p.location), v(p.residenceCountry)) == ("Petaling Jaya, Selangor, Malaysia", "MY"), (
                header
            )
    for address in ("No 12, Jalan Contoh 3/4, 47810 Petaling Jaya", "Jalan Contoh 3, Petaling Jaya"):
        p = parse_cv(f"Aina Rahman\nEngineer, Tampines, Singapore\n{contacts}\n{address}\n{job}")
        # Her address, not the title's places: its town, which HyPlug knows.
        assert v(p.location) == "Petaling Jaya, Malaysia", address
    # Nor is a job's line near the top: it has dates, or it is in the work history.
    for line in (
        "Data Analyst, Kontoh, Jakarta, Indonesia | 2016 \u2013 2018",
        "Data Analyst, Jakarta, Indonesia | 2016 \u2013 2018",
        "Data Analyst, Kuala Lumpur, Malaysia",
    ):
        p = parse_cv(f"Aina Rahman\n{contacts}\nExperience\n{line}\n- Built things.\n")
        assert v(p.location) is None, line


def test_a_wish_or_a_label_before_the_title_is_no_location() -> None:
    # Review of the fix above: a wish or a label before the title ("Seeking:", "Target Role:",
    # "Objective:") names the job she would like or applies for, and its places where she would
    # like to work: no location, and where she lives is read as before (her phone's country, or
    # the places on a line without a wish).
    job = "Experience\nEngineer | Contoh Pte Ltd | 2019 \u2013 Present\n- Built things.\n"
    kl = "Data Analyst, Kuala Lumpur, Malaysia"
    for top, sg, india in (
        *((f"Seeking {kl}", "SG", "IN"), (f"Seeking: {kl}", "SG", "IN"), (f"Looking for: {kl}", "SG", "IN")),
        *((f"Interested in: {kl}", "SG", "IN"), (f"Preferred Position: {kl}", "SG", "IN")),
        ("Target Position: Software Engineer, Petaling Jaya, Selangor, Malaysia", "SG", "IN"),
        ("Target Role: Software Engineer, Bengaluru, Karnataka, India", "SG", "IN"),
        ("Open to: Product Manager, Makati City, Philippines", "SG", "IN"),
        *(
            (f"Open to {kl}", "SG", "IN"),
            (f"Relocating as {kl}", "SG", "IN"),
            (f"Preferred Job: {kl}", "SG", "IN"),
        ),
        *((f"Willing to work as {kl}", "SG", "IN"), (f"Objective: {kl}", "MY", "MY")),
        *((f"Applying for: {kl}", "MY", "MY"), (f"Position Applied: {kl}", "MY", "MY")),
        (f"Aspiring {kl}", "MY", "MY"),
    ):
        for contacts, code in (
            ("weiling@example.com | +65 9123 4567", sg),
            ("vinod@example.com | +91 98604 70944", india),
        ):
            p = parse_cv(f"Wei Ling Tan\n{contacts}\n{top}\n{job}")
            assert (v(p.location), v(p.residenceCountry)) == (None, code), (top, contacts)
