"""Numbers in an English call with Malay or Chinese in it
(dictation/mixed_numbers.py): one the English reader heard is never lost or
cut for the Malaysian one's, which is weak with them, and what the English one
adds of its own goes. With stand-in answers of the two readers."""

from __future__ import annotations

import pytest

from hiringplug_ai.dictation.figures import figures
from hiringplug_ai.dictation.mixed import LATE_SECONDS, with_malay_and_chinese

from .two_readers import Said, said


def heard(words: str, likely: float = -0.2) -> Said:
    """The Malaysian reader's answer, as late as it gives its words."""
    answer = said(words, likely)
    answer.timestamps = [at + LATE_SECONDS for at in answer.timestamps]
    return answer


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        # The Malay comes in around the figure, which stays.
        ("so guy need five k now", "so gaji saya 0.5k@1.2 now@2", "so gaji saya five k now"),
        ("my pay is 26,000 a month", "my gaji is 2,600 a month", "my gaji is 26,000 a month"),
        ("the cute 26,000 day month", "the cuti 2,600 dia month", "the cuti 26,000 dia month"),
        ("the cute day twelve weeks", "the cuti dia panjang weeks", "the cuti dia panjang twelve weeks"),
        ("my notes three months only", "my notis dua bulan je", "my notis three bulan je"),
        ("my notice is three boolean okay", "my notis is tiga bulan okay", "my notis is tiga bulan okay"),
        # The same figure by both, in words and in digits: once, and whole.
        ("my guard five k", "my gaji 5k@0.8", "my gaji five k"),
        ("I knock four thousand nine hundred", "I nak 4,900@0.8", "I nak four thousand nine hundred"),
        (
            "Notice saya tigabulan@0.8 okay@1.6",
            "Notis saya 3@0.8 bulan@1.2 okay@1.6",
            "Notis saya 3 bulan okay",
        ),
        # Cut short by the other, or without its thousands: the English one's.
        (
            "your guardians@0.4 two@1 point@1.2 five@1.4",
            "your gaji@0.4 is@0.8 2.@1.1",
            "your gaji two point five",
        ),
        (
            "gaji@0 saya lima ribu lima ratus a month",
            "gaji@0 saya 5,@0.8 500@1.8 a@2.4 month",
            "gaji saya 5,500 a month",
        ),
        (
            "my guard sire@0.8 lima ribu lima ratus a month",
            "my gaji saya@0.8 500@2.2 a@2.8 month",
            "my gaji saya lima ribu lima ratus a month",
        ),
        # One that cannot be a figure.
        ("the cute big day long", "the cuti 45,0 dia long", "the cuti big dia long"),
        # The English reader not sure of its own: no reason to keep it.
        ("the cute day twelve~-0.9 weeks", "the cuti dia panjang weeks", "the cuti dia panjang weeks"),
        # None heard: the other's is taken.
        ("my gadget lap and", "my gaji lapan ribu", "my gaji lapan ribu"),
    ],
)
def test_a_number_the_english_reader_heard_is_never_lost_or_cut(
    english: str, malaysian: str, want: str
) -> None:
    assert with_malay_and_chinese(said(english), heard(malaysian)) == want


@pytest.mark.parametrize(
    ("malaysian", "want"),
    [
        ("gaji RM10, 00", "gaji RM10,000"),
        ("gaji RM8, 500", "gaji RM8,500"),
        ("gaji 45,00", "gaji 45,000"),
        ("gaji 45,00.", "gaji 45,000."),
        ("nombor 1, 2, 3", "nombor 1, 2, 3"),
        ("umur 21, 22", "umur 21, 22"),
        ("gaji 1,250, 500", "gaji 1,250, 500"),
    ],
)
def test_the_malaysian_readers_thousands_are_made_whole(malaysian: str, want: str) -> None:
    assert with_malay_and_chinese(said(""), said(f"saya punya dah {malaysian}")) == f"saya punya dah {want}"


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        ("Okay, $140 a month.", "ok, 140 a month,", "Okay, 140 a month."),
        ("a car allowance of $850.", "a car allowance of RM850.", "a car allowance of 850."),
        ("income of $48,000", "income of forty eight thousand", "income of 48,000"),
        # Said, or the other has not got the amount: it stays.
        ("around $150, or $180", "around 150 or 180 dollars", "around $150, or $180"),
        ("it's $1,000 every year", "it's $1,000 every year", "it's $1,000 every year"),
        ("it's about $500.", "it's about", "it's about $500."),
        ("it's about $500.", "it's about 5", "it's about $500."),
        # Beside Malay too.
        ("my guard is $5,000 a month", "my gaji is 5,000 a month", "my gaji is 5,000 a month"),
    ],
)
def test_a_dollar_sign_nobody_said_goes(english: str, malaysian: str, want: str) -> None:
    assert with_malay_and_chinese(said(english), heard(malaysian)) == want


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        ("Expected is 5005.@0.8", "Expected is five@0.8 thousand five.", "Expected is 5,500."),
        ("I want 12005@0.8 only@2", "I want twelve@0.8 thousand five only", "I want 12,500 only"),
        # A year too is said so: the words.
        ("since 2005@0.4 now@1.6", "since two@0.4 thousand five now", "since two thousand five now"),
        # The other did not hear it so.
        ("Expected is 5005.@0.8", "Expected is 5005.", "Expected is 5005."),
        ("Expected is 5005.@0.8", "Expected is four@0.8 thousand five.", "Expected is 5005."),
        ("room 5005@0.4 please@1.6", "room five@0.4 double oh five please", "room 5005 please"),
    ],
)
def test_five_thousand_five_is_not_5005(english: str, malaysian: str, want: str) -> None:
    assert figures(with_malay_and_chinese(said(english), heard(malaysian))) == want
