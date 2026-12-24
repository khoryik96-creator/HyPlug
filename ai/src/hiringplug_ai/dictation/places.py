"""Towns, quarters and stations of Malaysia and Singapore, written by hand
for HyPlug: the English reader of a call writes them as English words that
sound like them, the Malaysian one as they are (mixed.py). Where a candidate
lives or can travel to is a fact about them."""

from __future__ import annotations

from collections.abc import Sequence

# One word is enough: none is an everyday English word or a common first name.
_PLACES = """
aljunied ampang bahru balakong bangi bangsar batok bedok bentong bharu bintang bintulu bishan blangah
brickfields buangkok bugis buloh butterworth changi cheras clementi cyberjaya damansara dengkil dhoby
eunos geylang ghaut gombak gudang hartamas hougang ipoh iskandar jinjang johor jurong kajang kallang
katong kedah kelana kelantan kemaman kembangan kepong kerteh khatib kiara kinabalu klang kluang kranji
kuala kuantan kuching kulai kulim labuan langat langkawi lumpur marsiling melaka mertajam muar negeri
nilai novena pahang pahat pantai payoh penang pengerang perai perlis petaling pinang pontian prai puchong
pulau punggol puteri putrajaya raffles rawang sabah sandakan sarawak segamat segambut selangor selayang
semenyih sembawang senai senawang sengkang sentosa sentul sepang serangoon serdang seremban setapak
setiawangsa siglap sitiawan skudai subang sunway tampines tanjong tanjung tawau telok teluk temerloh
terengganu titiwangsa tuas woodlands yishun
"""
# Names with a word in them that is English, a person's name or too short to
# go by ("orchard", "Marina", "mo"): only whole.
_NAMES = """
alor setar, alor star, ang mo kio, ara damansara, ayer keroh, bandar utama, batu caves, batu gajah,
batu kawan, batu pahat, bayan baru, bayan lepas, boat quay, boon keng, boon lay, bukit batok,
bukit bintang, bukit gombak, bukit jalil, bukit mertajam, bukit merah, bukit panjang, bukit timah,
buona vista, cameron highlands, choa chu kang, clarke quay, desa parkcity, dhoby ghaut, farrer park,
genting highlands, holland village, iskandar puteri, johor bahru, joo chiat, joo koon, kelana jaya,
kent ridge, kota bharu, kota damansara, kota kinabalu, kota tinggi, kuala langat, kuala lumpur,
kuala selangor, lim chu kang, marina bay, marina south, marine parade, mont kiara, mount kiara,
negeri sembilan, orchard road, outram park, pasir gudang, pasir ris, paya lebar, petaling jaya,
port dickson, port klang, potong pasir, raffles place, seberang jaya, seberang perai, seri kembangan,
setia alam, shah alam, sri hartamas, sri petaling, subang jaya, sungai besi, sungai buloh, sungai long,
sungai petani, taman desa, taman tun, tanah merah, tanjong pagar, tanjong rhu, telok ayer, telok blangah,
teluk intan, tiong bahru, toa payoh, wangsa maju, yew tee, yio chu kang
"""
# As the Malaysian reader was seen to spell some of them.
SPELT = {"imokio": "Ang Mo Kio", "ishun": "Yishun", "katung": "Katong"}

PLACES = frozenset(_PLACES.split()) | {name.lower().replace(" ", "") for name in SPELT.values()}
_WHOLE = frozenset(tuple(name.split()) for name in _NAMES.split(","))
_LONGEST = max(map(len, _WHOLE))


def places_in(words: Sequence[str]) -> list[range]:
    """The places among words (as mixed_words.Word.key has them), each from its first word to its last."""
    keys = [word.split("'")[0] for word in words]
    found = []
    i = 0
    while i < len(keys):
        lengths = (n for n in range(min(_LONGEST, len(keys) - i), 1, -1) if tuple(keys[i : i + n]) in _WHOLE)
        n = next(lengths, int(keys[i] in PLACES))
        if n:
            found.append(range(i, i + n))
        i += n or 1
    return found
