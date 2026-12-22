"""A table whose columns did not survive (benefits_tables.py) is told to the recruiter: every figure is
somewhere in what was read, but perhaps under another plan. Made-up tables only."""

from __future__ import annotations

from hiringplug_ai.jobs.benefits_tables import astray

MERGED = """Harbour Care plans
Benefit Plan 1 Plan 2 Plan 3 Plan 4
Ward a day $400 $300 $200 $100
Surgery $15,000 $12,000 $9,000
Major medical 90,000 80,000"""


def test_a_row_with_fewer_figures_than_the_table_has_columns_is_said() -> None:
    assert astray(MERGED) == [
        "The columns of a table in it do not line up (3 figures for 4 columns in “Surgery $15,000 $12,000 "
        "$9,000”): compare what each plan gets with the table itself"
    ]
    whole = MERGED.replace("$9,000", "$9,000 $6,000").replace("80,000", "80,000 $70,000 $60,000")
    assert astray(whole) == []


def test_a_table_with_its_cells_apart_is_not_said() -> None:
    table = "Benefit | Plan 1 | Plan 2 | Plan 3 | Plan 4\nSurgery | $15,000 | $12,000 | $9,000 |"
    assert astray(table) == []
    assert astray("Grade 41 to 44: RM 60\nGrades 1, 2 and 3: RM 40, RM 50 and RM 60") == []


def test_a_table_read_a_column_at_a_time_is_said() -> None:
    scan = "Manager\nExecutive\nClerk\nDriver\n60.00 120.00\n45.00 100.00\n40.00 90.00\n35.00 80.00"
    [said] = astray(scan)
    assert said.startswith("A table in it was read a column at a time")
    assert "“60.00 120.00”" in said
