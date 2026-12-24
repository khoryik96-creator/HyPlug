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
        # Not sure of it: the town, though less likely.
        ("our planner in Milan~-0.11 now", "our planner in Nilai~-0.41 now", "our planner in Nilai now"),
        ("the Buki Intang office", "the Bukit Bintang office", "the Bukit Bintang office"),
        # Of several words, and spelt the Malaysian reader's own way: no Malay
        # piece, so the English around it stands.
        ("I stayed in Amazon@1.2", "I stay in Ang@1.2 Mo@1.35 Kio@1.45", "I stayed in Ang Mo Kio"),
        ("I stayed in Amazon.@1.2 yes@2", "I stay in Imokio.@1.2 yes@2", "I stayed in Ang Mo Kio. yes"),
        # Sure of it, but the Malaysian reader hardly less.
        (
            "I live in Pataling~-0.03 Jaya~-0.03",
            "I live in Petaling~-0.18 Jaya~-0.18",
            "I live in Petaling Jaya",
        ),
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
        # Neither was sure: no number is lost for it.
        ("at ten~-0.45@0.8 pennies~-0.9@1 now@2", "at Tampines~-0.6@0.8 now@2", "at 10 Tampines now"),
        # An amount is no town.
        ("it takes two@0.8 hours@1 now@1.6", "it takes Tuas@0.8 now@1.6", "it takes two hours now"),
        ("it takes 2@0.8 hours@1 now@1.6", "it takes Tuas@0.8 now@1.6", "it takes 2 hours now"),
    ],
)
def test_a_number_said_beside_a_town_stays(english: str, malaysian: str, want: str) -> None:
    assert written(english, malaysian) == want


@pytest.mark.parametrize(
    ("english", "malaysian", "want"),
    [
        # Sure of a number, or likelier than the town.
        (
            "a raise of ten~-0.01@1.2 pounds~-0.01@1.4 only@2",
            "a raise of Tampines~-0.4@1.25 only@2",
            "a raise of 10 pounds only",
        ),
        (
            "she got ten~-0.1@0.8 points~-0.1@1 more@1.6",
            "she got Tampines@0.8 more@1.6",
            "she got 10 points more",
        ),
        # An amount, though not sure of it.
        ("in two@0.8 weeks'@1 time@1.8", "in Tuas~-0.1@0.8 time@1.8", "in two weeks' time"),
        ("in two@0.8 minutes@1 time@1.8", "in Tuas~-0.1@0.8 time@1.8", "in two minutes time"),
        # Sure of other words, a name, another town.
        ("send it to~-0.01@0.8 us~-0.01@1 by@1.6", "send it Tuas~-0.9@0.8 by@1.6", "send it to us by"),
        ("I met Ishan~-0.01 there", "I met Ishun there", "I met Ishan there"),
        ("I live near Bedok~-0.02 now", "I live near Batok~-0.9 now", "I live near Bedok now"),
        # In a piece mostly Malay too, which is the Malaysian reader's whole.
        (
            "sire tinggal the Kallang~-0.01 seek a rang",
            "saya tinggal di Klang~-0.9 sekarang tau",
            "saya tinggal di Kallang sekarang tau",
        ),
    ],
)
def test_what_the_english_reader_was_surer_of_is_no_town(english: str, malaysian: str, want: str) -> None:
    assert written(english, malaysian) == want


def test_a_rude_word_never_stands_for_a_town_however_sure() -> None:
    english = "he moved to ten~-0.01@1.2 penis~-0.01@1.4 lah@2"
    assert written(english, "he moved to Tampines~-0.4@1.2 lah@2") == "he moved to Tampines lah"


@pytest.mark.parametrize(
    ("english", "malaysian"),
    [
        ("Jurong, Tuas, not~-0.1 Changi", "Jurong@0 Tuas@0.4 Changi@1.2"),
        ("she cannot~-0.1 do Bedok, Hougang, Changi", "she can do Bedok Hougang Changi"),
        ("Kelvin stays Bishan, works Novena", "Calvin~-0.8 stay Bishan, work Novena"),
    ],
)
def test_towns_do_not_make_an_english_piece_malay(english: str, malaysian: str) -> None:
    assert written(english, malaysian) == english.replace("~-0.1", "")


def test_towns_do_not_make_a_malay_piece_english() -> None:
    # Two of its four other words are Malay: whole, without what the English reader made of the end.
    english = "I think you sun@1.7 the pass a race so~-1@2.8 it's~-1@2.9 a~-1@3"
    malaysian = "I think kat sana@1.7 Pasir@2 Ris@2.3"
    assert written(english, malaysian) == "I think kat sana Pasir Ris"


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
