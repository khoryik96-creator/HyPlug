"""What to listen for on a call, from the names its page knows (names.py):
each name as people say it, without "Sdn Bhd" or a title, and the parts of it
that are said alone: "Nurul Ain" and "Hassan" of "Nurul Ain binti Hassan". A
part that is an everyday word, English or Malay, is not listened for alone:
the readers write it as it is, and "health" is not the client. Pure."""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Sequence
from itertools import pairwise

from ..cvstudio_blind_guard import ordinary_word
from .malay_words import maybe, surely
from .names_alike import plain
from .places import PLACES

# A part said alone has as many letters: "Lim" sounds like many a word.
SHORTEST = 4
LONGEST_WORDS = 6  # nobody says a longer name in full
MOST = 250  # of what 60 names come to

_BRACKETS = re.compile(r"[(\[]([^)\]]*)[)\]]?")
_FATHERS = re.compile(r"(?<!\S)(?:[ad]/[lp]|[sd]/o|bt|bte)\.?(?!\S)", re.IGNORECASE)  # written, not said
_NEXT_NAME = re.compile(r"[,;|/]|\s[-\u2013\u2014]\s|\s@\s")  # "Tan Ah Kow @ Jason Tan"
_TITLES = re.compile(
    r"^(?:(?:mr|mrs|ms|mdm|madam|miss|dr|prof|ir|ts|dato|datuk|datin|tan sri|puan sri|tun|haji|hajah|hj|"
    r"encik|en|puan|pn|cik)[.']?(?!\S)\s*)+",
    re.IGNORECASE,
)
_LEGAL = re.compile(r"(?:sdn|bhd|berhad|pt[ey]|ltd|limited|inc|ll[cp]|pl[tc]|corp|corporation|co|gmbh)\.?")
_BETWEEN = {"bin", "binti", "b", "al", "ap", "and", "of", "the", "for", "in", "de"}
# In the names of firms and schools, and said in every other call: a word of
# its own in Malay, or the English one spelt the Malay way.
_FIRMS = """
agensi akademi asia bank digital elektrik elektronik farmasi global harmoni industri institut klinik kolej
kumpulan logistik malaysia maktab pekerjaan perkhidmatan perunding politeknik restoran singapura singapore
syarikat teknik teknologi universiti
"""
# Lands, their people and what they speak: said on many a call, and written as
# they are by both readers. "Malay" is not the "Malaya" of a university.
_LANDS = """
africa african america american arab arabic asian australia australian bangladesh belgium brazil britain
british brunei cambodia canada cantonese chinese dubai dutch england english europe european filipino france
german germany hokkien india indian indonesia indonesian italian italy japanese korea korean london malay
malaya malaysian myanmar nepal netherlands pakistan philippines qatar russia russian saudi singaporean spain
spanish swiss switzerland taiwan tamil thai thailand vietnam vietnamese
"""
_COMMON = frozenset((_FIRMS + _LANDS).split())


def listened_for(names: Iterable[str]) -> list[str]:
    """Every way the names may be said, each once, as it is spelt."""
    found: dict[str, str] = {}
    for name in names:
        # "Lim Mei Ling (Dana)": by either. "Bluewater (M) Sdn Bhd": without it.
        for whole in (_BRACKETS.sub(" ", name), *_BRACKETS.findall(name)):
            for one in _NEXT_NAME.split(_FATHERS.sub(" ", whole)):
                for said in _ways(_TITLES.sub("", one.strip()).split()):
                    found.setdefault(plain(said), said)
    return list(found.values())[:MOST]


def known(text: str) -> bool:
    """Whether all of it are everyday words or places: what a reader writes so, it heard so."""
    text = plain(text)
    words = re.sub(r"\bhong kong\b", "", text).split()  # neither of the two is a word by itself
    return bool(text) and all(w in PLACES or _everyday(w) for w in words)


def _ways(words: Sequence[str]) -> Iterator[str]:
    # Without what the English reader never writes: "Mei Tan \u9648\u7f8e".
    words = [w for w in words if plain(w) or any(c.isdigit() for c in w)]
    while words and (_LEGAL.fullmatch(words[-1].lower()) or plain(words[-1]) == "and"):  # "Bluewater & Co"
        words = words[:-1]
    # How a figure is said is not told by how it is written: "7-Eleven", "3M".
    figure = any(c.isdigit() for word in words for c in word)
    if 1 < len(words) <= LONGEST_WORDS and not figure and not all(map(_english, words)):
        yield " ".join(words)
    parts = [w for w in words if plain(w) and not any(c.isdigit() for c in w)]
    fathers = [w for w in parts if plain(w) not in ("bin", "binti")]
    if 1 < len(fathers) < len(parts):
        yield " ".join(fathers[:LONGEST_WORDS])
    if len(fathers) > 2:
        for pair in pairwise(fathers):
            if not all(map(_everyday, pair)) and not _BETWEEN & {plain(w) for w in pair}:
                yield " ".join(pair)
    capitals = len(words) > 1 and all(w.isupper() for w in words)
    for part in fathers:
        letters = part.isupper() and not capitals and len(part) <= SHORTEST + 1  # CIMB, HSBC: said as letters
        if len(plain(part)) >= SHORTEST and not letters and not _everyday(part):
            yield part


def _english(word: str) -> bool:
    return not plain(word) or ordinary_word(plain(word))


def _everyday(word: str) -> bool:
    key = plain(word)
    if key in PLACES:  # a town is a name; the page gives the candidate's
        return False
    return key in _COMMON or ordinary_word(key) or surely(key) or maybe(key)
