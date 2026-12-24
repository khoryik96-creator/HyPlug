"""Numbers the fast reader writes in words, as figures (dictation/figures.py):
a salary reads as one, and nothing that is not surely one number is touched."""

from __future__ import annotations

import pytest

from hiringplug_ai.dictation.figures import figures


@pytest.mark.parametrize(
    ("said", "written"),
    [
        ("My salary is twenty six thousand three hundred and forty.", "My salary is 26,340."),
        ("Thirty four point six percent margin", "34.6 percent margin"),
        ("RM eight thousand five hundred a month", "RM 8,500 a month"),
        ("eight thousand five hundred ringgit", "8,500 ringgit"),
        ("Fifteen people, twenty-six offices", "15 people, 26 offices"),
        ("three hundred and fifty thousand", "350,000"),
        ("a hundred and twenty thousand", "120,000"),
        ("eighty five hundred, twelve hundred", "8,500, 1,200"),
        ("one hundred and one", "101"),
        ("eighteen k basic, eight point five K now, nine K", "18k basic, 8.5k now, 9k"),
        ("one point two million and two million", "1.2 million and 2 million"),
        ("two million five hundred thousand", "2,500,000"),
        ("eight point five thousand", "8.5 thousand"),
        ("zero point five, ten point oh five", "0.5, 10.05"),
        ("in two thousand and twenty six", "in 2026"),
        (
            "between twenty six thousand and twenty eight thousand",
            "between 26,000 and 28,000",
        ),
        ("fifteen thousand to eighteen thousand", "15,000 to 18,000"),
        ("ten to fifteen, or twenty and thirty", "10 to 15, or 20 and 30"),
        ("a thirty-day notice", "a 30-day notice"),
        ("between two hundred and three hundred", "between 200 and 300"),
        ("between RM one hundred and fifty and two hundred", "between RM 150 and 200"),
        (
            "Between one thousand eight hundred and twenty eight thousand six hundred and ten.",
            "Between 1,800 and 28,610.",
        ),
        (
            "between four thousand five hundred ringgit and five thousand and two hundred",
            "between 4,500 ringgit and 5,200",
        ),
        ("between us. One hundred and fifty thousand", "between us. 150,000"),
        ("between jobs, one hundred and twenty thousand", "between jobs, 120,000"),
        ("two thousand and five hundred", "2,500"),
        # A unit straight after a thousand is hundreds here, never 3,005.
        ("My salary is three thousand five.", "My salary is 3,500."),
        ("six thousand two a month", "6,200 a month"),
        ("They offered four thousand eight but I said no", "They offered 4,800 but I said no"),
        ("as high as one thousand five?", "as high as 1,500?"),
        ("twenty two thousand five.", "22,500."),
        ("only a thousand five", "only 1,500"),
        ("between three thousand and four thousand five", "between 3,000 and 4,500"),
        ("two million five", "2,500,000"),
        ("two thousand seven a month", "2,700 a month"),  # so not a year
        ("eight thousand and five", "8,005"),
    ],
)
def test_a_number_said_in_words_is_written_as_figures(said: str, written: str) -> None:
    assert figures(said) == written


@pytest.mark.parametrize(
    "said",
    [
        "one month notice, two or three kids, nine",
        "in twenty twenty six, since nineteen ninety nine",
        "at ten thirty, twenty four seven",
        "zero one two three four five six seven",
        "twelve five or so",
        "eight to nine thousand",
        # Never 728,000: 700 and 28,000. Nor 500 to 600,000, which may be thousands both.
        "between seven hundred and twenty eight thousand, depending on experience",
        "between five hundred and six hundred thousand",
        "between fifteen and eighteen thousand",
        "between twenty thousand and five hundred and thirty thousand",  # to 530,000 or 30,000
        "fifteen to eighteen thousand",
        "fifteen, sixteen thousand",
        "one, two thousand",
        "five to ten years",
        "nine and a half thousand, ten and a half",
        "the twenty first of May, my thirty-second try",
        "a hundred percent, a thousand times, hundreds of thousands",
        "one hundred and fifty two hundred",  # 150, then 200: never 5,200
        "at one point five of us left",
        "half a million",
        # 1,500 to 2,000; 8,000 and five months; 8,500 or 8,600; a year; 100,500 or 105,000.
        "a thousand five to two thousand",
        "eight thousand five months",
        "eight thousand five or six hundred",
        "eight thousand five, six hundred",
        "three thousand five and four thousand six",
        "since two thousand seven.",
        "one hundred thousand five",
        "someone attended and often",
        "8 thousand, RM 8,500, 26 hundred",
        "",
    ],
)
def test_what_is_not_surely_one_number_stays_as_said(said: str) -> None:
    assert figures(said) == said


@pytest.mark.parametrize(
    ("its_own", "written"),
    [
        ("My salary now is 3,005.", "My salary now is three thousand five."),
        ("My salary now is 3,0005", "My salary now is three thousand five"),
        ("RM3,005 or RM 24,008 a month", "RM three thousand five or RM twenty four thousand eight a month"),
        ("$4,008 a month", "four thousand eight dollars a month"),
        ("$4,008 Singapore dollars", "four thousand eight Singapore dollars"),
        ("3,050, 100,005, 1,250,005, 3,005.50 and 3005", "3,050, 100,005, 1,250,005, 3,005.50 and 3005"),
    ],
)
def test_the_readers_own_3005_goes_back_to_the_words(its_own: str, written: str) -> None:
    assert figures(its_own) == written


def test_a_misheard_ringgit_is_put_right_and_never_added() -> None:
    assert (
        figures("basic is thirty thousand ringgi, then 900 ringot")
        == "basic is 30,000 ringgit, then 900 ringgit"
    )
    assert figures("RN 2490 a month, I ask for RN forty thousand") == "RM 2490 a month, I ask for RM 40,000"
    for kept in (
        "Ringgit",
        "she is an RN, 5 years",
        "RN 12 ward",
        "a ringing phone",
        "ring it up",
        "8,500 a month",
    ):
        assert figures(kept) == kept


def test_a_number_the_piece_was_cut_in_stays_in_words() -> None:
    # The rest of it is in the next piece: "twenty six thousand | three
    # hundred" reads right in words, "26,000 300" does not.
    assert figures("I asked for twenty six thousand", cut_end=True) == "I asked for twenty six thousand"
    assert figures("Three hundred and forty a month.", cut_start=True) == "Three hundred and forty a month."
    # Cut at a pause (the usual cut), or with words after it: the number is whole.
    assert figures("I asked for twenty six thousand.") == "I asked for 26,000."
    assert figures("Fifteen thousand is fine", cut_end=True) == "15,000 is fine"
    # "three thousand five | hundred" too.
    assert figures("I asked for three thousand five", cut_end=True) == "I asked for three thousand five"
