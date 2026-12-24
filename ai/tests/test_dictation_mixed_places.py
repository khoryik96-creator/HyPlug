"""Towns of Malaysia and Singapore in an English call (dictation/places.py,
mixed_places.py): written as the Malaysian reader heard them, a number the
English one made of a part of the name gone with it, one said beside it kept.
With stand-in answers of the two readers."""

from __future__ import annotations

import pytest

from hiringplug_ai.dictation.figures import figures
from hiringplug_ai.dictation.mixed import with_malay_and_chinese
from hiringplug_ai.dictation.places import places_in

from .two_readers import heard, said


def written(english: str, malaysian: str) -> str:
    return figures(with_malay_and_chinese(said(english), heard(malaysian)))


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        ("she lives in you@1.2 soon@1.4 now@2", "she lives in Yishun@1.2 now@2", "she lives in Yishun now"),
        ("the yard in too@1.2 us@1.4 now@2", "the yard in Tuas@1.2 now@2", "the yard in Tuas now"),
        (
            "he moved to pass a race today",
            "he moved to Pasir@1.2 Ris@2 today@2.4",
            "he moved to Pasir Ris today",
        ),
        ("our planner in Milan today", "our planner in Nilai today", "our planner in Nilai today"),
        ("the Buki Intang office", "the Bukit Bintang office", "the Bukit Bintang office"),
        # Of several words, and spelt the Malaysian reader's own way: no Malay
        # piece, so the English around it stands.
        ("I stayed in Amazon@1.2", "I stay in Ang@1.2 Mo@1.35 Kio@1.45", "I stayed in Ang Mo Kio"),
        ("I stayed in Amazon.@1.2 yes@2", "I stay in Imokio.@1.2 yes@2", "I stayed in Ang Mo Kio. yes"),
        ("near issue@0.4 night@0.7 yes@1.2", "near Ishun,@0.4 yes@1.2", "near Yishun, yes"),
    ],
)
def test_a_town_is_written_as_the_malaysian_reader_heard_it(english: str, malaysian: str, want: str) -> None:
    assert written(english, malaysian) == want


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        (
            "we moved to@1 ten@1.32 pennies@1.48 last@2 year",
            "we moved to@1 Tampines@1.36 last@2 year",
            "we moved to Tampines last year",
        ),
        ("the yard in@1 2@1.2 us@1.4 now@2", "the yard in@1 Tuas@1.2 now@2", "the yard in Tuas now"),
        (
            "with 10@0.6 John@0.8 Pagar@1.1 people@2",
            "with Tanjong@0.6 Pagar@1 people@2",
            "with Tanjong Pagar people",
        ),
        # Another number before it, said.
        (
            "block 21@0.4 ten@1.32 pennies@1.48 lah@2",
            "block 21@0.4 Tampines@1.36 lah@2",
            "block 21 Tampines lah",
        ),
    ],
)
def test_a_number_made_of_a_towns_own_sound_goes(english: str, malaysian: str, want: str) -> None:
    assert written(english, malaysian) == want


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        (
            "at ten@0.4 pennies@0.6 Street@1 11@1.4 yes@2",
            "at Tampines@0.44 Street@1 11@1.4 yes@2",
            "at Tampines Street 11 yes",
        ),
        ("block ten@0.4 pennies@0.7 yes@1.4", "block 10@0.4 Tampines@0.7 yes@1.4", "block 10 Tampines yes"),
        ("block ten@0.4 pennies@0.6 yes@1.4", "block 10@0.4 Tampines@0.55 yes@1.4", "block 10 Tampines yes"),
        # Before the town's own time, or not like the sound of it.
        ("block ten@0.4 pennies@1 yes@1.6", "block Tampines@1 yes@1.6", "block 10 Tampines yes"),
        ("over 10@0.8 people@1.6", "over Jurong@0.8 people@1.6", "over Jurong 10 people"),
        # The Malaysian reader missed the number, or ran it into the name.
        ("block ten@0.4 Tom@0.7 pins@0.9 yes@1.4", "block Tampines@0.7 yes@1.4", "block 10 Tampines yes"),
        ("block ten@0.5 Tampines@0.7 yes@1.4", "block Tampines@0.55 yes@1.4", "block 10 Tampines yes"),
        ("block 2 to@0.8 us@1 yes@1.6", "block Tuas@0.8 yes@1.6", "block 2 Tuas yes"),
        (
            "10 minutes from ten@1.2 pennies@1.4 only@2",
            "10 minutes from Tampines@1.2 only@2",
            "10 minutes from Tampines only",
        ),
        ("bus 27 to you@1.2 soon@1.4 lah@2", "bus 27 to Yishun@1.2 lah@2", "bus 27 to Yishun lah"),
        ("my guard 3,000 in Duru now", "my gaji 3,000 in Jurong now", "my gaji 3,000 in Jurong now"),
        ("Nilai@0 1 is open", "Nilai@0 is@0.8 open", "Nilai 1 is open"),
        # An amount is no town.
        ("it takes two@0.8 hours@1 now@1.6", "it takes Tuas@0.8 now@1.6", "it takes two hours now"),
        ("it takes 2@0.8 hours@1 now@1.6", "it takes Tuas@0.8 now@1.6", "it takes 2 hours now"),
    ],
)
def test_a_number_said_beside_a_town_stays(english: str, malaysian: str, want: str) -> None:
    assert written(english, malaysian) == want


def test_a_name_that_is_an_english_word_too_counts_only_whole() -> None:
    for word in ("orchard", "Marina", "Holland", "mo", "ang", "Simei"):
        assert written("the awkward is here now", f"the {word} is here now") == "the awkward is here now"
    assert written("on awkward wrote now", "on Orchard Road now") == "on Orchard Road now"
    assert places_in(["marina", "from", "toa", "payoh", "and", "shah", "alam's", "mall", "bedok"]) == [
        range(2, 4),
        range(5, 7),
        range(8, 9),
    ]
    # Cut off at the end of what was said.
    assert places_in(["petaling", "jaya"]) == [range(2)]
    assert places_in(["ang", "mo"]) == []
