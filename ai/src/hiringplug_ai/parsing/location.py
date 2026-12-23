"""Where a candidate lives, as a recruiter reads it: the town, its state
and its country ("Ipoh, Perak, Malaysia", "Pune, Maharashtra, India",
"Tampines, Singapore"), the country added when the CV leaves it out
("Shah Alam, Selangor"); from a labelled address ("Home Address: ..."), a
place among the header's contacts ("Shah Alam, Selangor | 012-..."), or
the places after a title.
"""

from __future__ import annotations

import re

from .choice import Choice, first, ordered
from .contacts import _CONTACTS_SPLIT, EMAIL_RE, referee_lines
from .dates import RANGE_RE
from .job_groups import role_title
from .layout import Line, heading_key
from .linkedin_pdf import linkedin_marked
from .particulars import up_to_a_blank
from .residence import ABROAD, COUNTRY_RE, ELSEWHERE_RE, address_country, home_lines
from .vocab import COMPANY_RE, INSTITUTION_RE, PLACES, SG_ESTATES, TABLE_HEADER_RE, WANTS, is_town

# "Address:", "Home Address :", "Alamat Rumah:", "Address | : | ..." (a Word
# table's row), "Address" and a tab; "Based in Penang" needs no colon.
_KINDS = r"(?:home|current|residential|mailing|permanent|correspondence|postal|present|contact)"
LOCATION_LABEL_RE = re.compile(
    rf"^(?:(?:{_KINDS}\s+)?address|(?:current\s+)?location|alamat(?:\s+(?:rumah|surat[-\s]menyurat|tetap))?|"
    r"domicile|city\s+of\s+residence)\s*(?:\([^)]*\)\s*)?(?:[:：|\t]\s*)+(.*)$"
    r"|^(?:based|living|residing|located)\s+in\s+(.+)$",
    re.I,
)
# "UX Designer, based in Penang": a place after the words, anywhere on the line.
_BASED_IN = re.compile(r"(?i)(?:^|[,|·]\s*|\s)(?:based|living|residing)\s+in\s+(.+)$")
_COUNTRY_TAIL = re.compile(
    r"\b(?:malaysia|singapore|indonesia|philippines|thailand|vietnam|india|brunei|hong kong|australia)\b",
    re.I,
)
# Malaysia's states and federal territories, and Singapore: the last part of
# "town, state" ("Shah Alam, Selangor", "Cheras, Kuala Lumpur").
_STATE = re.compile(
    r"(?i)^(?:johor|kedah|kelantan|melaka|malacca|negeri\s+sembilan|pahang|penang|pulau\s+pinang|perak|"
    r"perlis|sabah|sarawak|selangor|terengganu|kuala\s+lumpur|kl|putrajaya|labuan|singapore)$"
)
_SIDE = r"(?:\s+(?:north|south|east|west|central))?"
_SG_ESTATE = re.compile(
    r"(?i)\b(?:" + "|".join(SG_ESTATES.split()) + r"|ang\s+mo\s+kio|toa\s+payoh|"
    r"bukit\s+(?:batok|panjang|timah)|pasir\s+ris|choa\s+chu\s+kang|marine\s+parade|tiong\s+bahru)"
    + _SIDE
    + r"\b"
)
_POSTCODE = re.compile(r"\b\d{5,6}\b")
# An address's own words: a house, unit or street ("No. 8", "Jalan ...", "Blk 123").
_STREET_WORDS = re.compile(
    r"(?i)\b(?:no\.?|lot|unit|blk|block|jalan|jln|lorong|lrg|taman|tmn|persiaran|lebuh|lebuhraya|street|st|"
    r"road|rd|avenue|ave|lane|drive|close|crescent|condo(?:minium)?|apartment|residen[cs]\w*|kampung|kg|presint|precinct)\b"
)
_STREET = re.compile(_STREET_WORDS.pattern + r"|\d")
_SEP = re.compile(r"\s+(?:darul\s+\w+|d\.?\s?e\.?)$", re.I)  # "Selangor Darul Ehsan"
_FT = re.compile(r"(?i)^(?:federal\s+territory(?:\s+of)?|wilayah\s+persekutuan|w\.\s?p\.?|wp)(?:\s+|$)")
# A part that is only a number: "#05-67", "No. 12", "A-12-3", "Lot 123", "Level 5".
_UNIT = re.compile(r"(?i)^(?:no\.?|lot|unit|blk|block|level|lvl|tingkat|aras)?\s*#?\s*[a-z]?[\d][\w/-]*$")
_ABOUT = 120  # an address runs at most this long


def _tidy(part: str) -> str:
    """A part as a place's name: no postcode, unit, "Federal Territory of" or "Darul ..."."""
    part = _POSTCODE.sub("", part).strip(" .")
    if _UNIT.match(part):
        return ""
    part = _FT.sub("", _SEP.sub("", part)).strip(" .")
    return re.sub(r"\s{2,}", " ", part)


def _parts(address: str) -> list[str]:
    out: list[str] = []
    for part in (_tidy(p) for p in address.split(",")):
        if part and not (out and out[-1].lower() == part.lower()):  # "Singapore, Singapore"
            out.append(part)
    return out


def _known(part: str) -> bool:
    return is_town(part) or bool(_STATE.match(part))


def is_country(part: str) -> bool:
    """A country alone ("Australia", "United Kingdom", "UK")."""
    return bool(COUNTRY_RE.fullmatch(part) or _COUNTRY_TAIL.fullmatch(part)) or part.lower() in ABROAD


def _abroad_country(part: str) -> bool:
    """A country, but not Singapore: a city and a country, its town in its streets."""
    return is_country(part) and part.lower() != "singapore"


def _tidy4(part: str) -> str:
    """A part without its four-digit postcode ("Sydney NSW 2000": "Sydney NSW")."""
    return re.sub(r"(?<=[^\W\d])\s+\d{4}$", "", part)


def _squash(text: str) -> str:
    """Letters and digits only, as the server compares a value with its quote."""
    return "".join(c for c in text.lower() if c.isalnum())


# A country the CV leaves out, from a state or town of it the quote names
# ("Shah Alam, Selangor": Malaysia; "Tampines": Singapore). The server allows
# the same, from the same places (documents/place.go): keep the two alike.
_MY_PLACE = re.compile(
    r"(?i)\b(?:johor|kedah|kelantan|melaka|malacca|negeri\s+sembilan|pahang|penang|pulau\s+pinang|perak|perlis|"
    r"sabah|sarawak|selangor|terengganu|kuala\s+lumpur|putrajaya|labuan|petaling\s+jaya|shah\s+alam|"
    r"subang\s+jaya|klang|cyberjaya|ipoh|seremban|kuching|kota\s+kinabalu|kuantan|kota\s+bharu|alor\s+setar|miri|"
    r"puchong|cheras|kajang|bangi|ampang|bangsar|mont\s+kiara|damansara|seri\s+kembangan|semenyih|rawang|sepang|"
    r"setapak|kepong|wangsa\s+maju|bukit\s+jalil|butterworth|bukit\s+mertajam|taiping|sungai\s+petani|kangar|"
    r"sandakan|tawau|bintulu|sibu|muar|kluang|batu\s+pahat|skudai|nilai|port\s+dickson)\b"
)
_COUNTRY_OF = (("Malaysia", _MY_PLACE), ("Singapore", _SG_ESTATE))
# A place's name inside a street's ("Woodlands Road", "1 Malacca Street", "Jalan Ipoh"): no town.
_STREET_AFTER = re.compile(
    r"(?i)^\s+(?:road|rd|street|st|close|avenue|ave|drive|dr|lane|ln|crescent|cres|way|walk|link|terrace|"
    r"boulevard|highway|hwy)\b"
)
_STREET_BEFORE = re.compile(
    r"(?i)\b(?:jalan|jln|lorong|lrg|lebuh|lebuhraya|persiaran|lengkok|changkat|lintang|solok)\s+$"
)


def names_a_country(text: str) -> bool:
    """Whether text names a country, or a city abroad ("Leeds, United
    Kingdom", "Manchester, UK", "Napier, New Zealand")."""
    return bool(COUNTRY_RE.search(text) or ELSEWHERE_RE.search(text))


def country_of(text: str) -> str | None:
    """The country a place's own parts belong to, from one of its states or
    towns ("Shah Alam, Selangor": Malaysia; "Bedok Reservoir": Singapore);
    never from a street named after one ("Woodlands Road", "Jalan Ipoh"),
    nor when the parts name a country already."""
    if names_a_country(text):
        return None
    for name, place in _COUNTRY_OF:
        for m in place.finditer(text):
            if not (_STREET_AFTER.match(text[m.end() :]) or _STREET_BEFORE.search(text[: m.start()])):
                return name
    return None


def grounded(value: str, quote: str) -> bool:
    """Whether the server keeps a place read from a quote (that it reads as
    one, reads_as_place, aside): each of its parts
    is the quote's text, in order (a postcode, a unit or "Federal Territory
    of" left out between them), the last perhaps a country the quote leaves
    out but one of the other parts' states or towns belongs to."""
    parts = [_squash(p) for p in value.split(",")]
    whole = _squash(quote)
    if parts and parts[-1] not in whole:
        kept, added = (p.strip() for p in value.rsplit(",", 1)) if "," in value else ("", value)
        if names_a_country(quote) or country_of(kept) != added:
            return False
        parts = parts[:-1]
    at = 0
    for part in parts:
        found = whole.find(part, at) if part else -1
        if found < 0:
            return False
        at = found + len(part)
    return bool(parts)


# Words a sentence has, in small letters as in a sentence. Two make a
# sentence; one may be part of a place's name ("Sankt Johann in Tirol",
# "Stow on the Wold"). "Trinidad and Tobago", "Isle of Man" and "off Jalan
# Klang Lama" are places, so "and", "of" and "off" are not among them.
_SENTENCE_WORDS = frozenset(
    {
        "the",
        "to",
        "in",
        "for",
        "with",
        "from",
        "by",
        "was",
        "were",
        "are",
        "been",
        "has",
        "have",
        "had",
        "our",
        "my",
        "their",
        "his",
        "her",
        "we",
        "which",
        "who",
        "that",
        "this",
        "into",
        "than",
        "also",
        "while",
    }
)
_LIST_MARK = re.compile(r"^[-*–—]\s")
_PART_WORDS = 8  # "No 12 Jalan Contoh 50450 Kuala Lumpur" on one line is 7


def reads_as_place(value: str) -> bool:
    """Whether a value reads as where someone lives (a town, its state and
    country, or an address), not a line of work history copied word for word
    ("• Launched Northwind Pay in, the first corporate internet banking to
    ..."): no bullet or list mark, not two words only a sentence has, no
    part longer than an address's, and no longer than an address runs. The server
    keeps the same rule (aPlace in backend/internal/modules/documents/place.go):
    keep the two alike. Pure: unit tested."""
    value = value.strip()
    if not value or len(value) > _ABOUT or any(c in value for c in "@•▪●◦■►✓✔"):
        return False
    if _LIST_MARK.match(value) or any(len(part.split()) > _PART_WORDS for part in value.split(",")):
        return False
    # Words as written between spaces and commas: "Barrow-in-Furness" is one.
    words = (w.strip("().;:!?") for w in re.split(r"[\s,]+", value))
    return sum(w in _SENTENCE_WORDS for w in words) < 2


def _short_place(address: str) -> str:
    """The town, its state and its country ("..., 47301 Petaling Jaya,
    Selangor Darul Ehsan": "Petaling Jaya, Selangor, Malaysia"; "Pune,
    Maharashtra, India" as it is); a Singapore address by the town its
    street names ("Blk 123 Tampines St 11, Singapore 521123": "Tampines,
    Singapore"). The country is added when the CV leaves it out and names a
    state or town of it. With no town HyPlug knows: the town after the
    postcode, or the last two parts."""
    parts = _parts(address)
    if not parts:
        return address[:_ABOUT]
    if not _known(parts[0]) and (town := _ends_in_town(parts[0])):
        parts[0] = town  # the name beside it left out
    country = next((p for p in reversed(parts) if is_country(p)), None)
    # The town is the part after the postcode ("47300 Petaling Jaya"), else the first HyPlug
    # knows that is no country but Singapore ("Sydney NSW 2000, Australia": Sydney).
    led = next((_tidy(p) for p in address.split(",") if re.match(r"\s*\d{5}\s+\D", p)), "")
    at = (
        parts.index(led)
        if led in parts
        else next((i for i, p in enumerate(parts) if _known(p) and not _abroad_country(p)), None)
    )
    if at is None:  # a street's part last of all ("3 Bedok Close, Perth WA 6000": Perth WA)
        towns = [p for p in parts if not _STREET_WORDS.search(p)] or parts
        tries = [[_tidy4(p) for p in towns[-2:]], [_tidy4(towns[-1])]]
    else:
        town, rest = parts[at], [p for p in parts[at + 1 :] if p != country]
        estate = _SG_ESTATE.search(", ".join(parts[:at])) if town.lower() == "singapore" else None
        state = next((p for p in rest if _STATE.match(p)), rest[0] if rest else None)
        tries = [[estate.group(0).strip()]] if estate else []
        tries += [[town, state], [town]] if state else [[town]]
    for t in tries:
        add = country or country_of(", ".join(t))
        whole = [*t, add] if add and t[-1].lower() != add.lower() else t
        if grounded(value := ", ".join(whole), address):
            return _not_shouted(value)[:_ABOUT]
    return address[:_ABOUT]


def _ends_in_town(part: str) -> str | None:
    """The town a part ends with when the words before it are no place or
    address but a name or title beside it ("DANA LIM Kuala Lumpur": a header
    in two columns read as one line): "Kuala Lumpur". None for a place's own
    words ("Bandar Baru Bangi", "Taman Tun Dr Ismail") or an address."""
    words = part.split()
    if re.search(r"\d", part) or _STREET_WORDS.search(part):
        return None
    for k in range(min(3, len(words) - 1), 0, -1):
        town, before = " ".join(words[-k:]), words[:-k]
        if is_town(town) and not any(is_town(w) or w.lower().strip(".,") in PLACES for w in before):
            return town
    return None


_SHOUTED_WORD = re.compile(r"[A-Z][A-Z']*")


def _not_shouted(place: str) -> str:
    """A place's parts written in capitals as names are ("KUALA LUMPUR": "Kuala
    Lumpur", "KING'S LYNN": "King's Lynn"); short parts ("NSW") and
    words of two letters ("WP KUALA LUMPUR": "WP Kuala Lumpur") stay."""

    def word(m: re.Match[str]) -> str:
        return m.group() if len(m.group()) <= 2 else m.group().capitalize()

    parts = place.split(", ")
    return ", ".join(_SHOUTED_WORD.sub(word, p) if p.isupper() and len(p) > 3 else p for p in parts)


# An address on one line without commas, ending in a postcode and its town
# ("No: 12 Jalan Contoh 50450 Kuala Lumpur").
_RUN_ON = re.compile(r"^(?P<street>.+?)\s(?P<code>\d{5})\s+(?P<town>[^\d,:]+?)\.?$")


def _run_on_address(text: str) -> bool:
    """Whether a line is a street and then a postcode and a town HyPlug knows,
    with no commas. Pure: unit tested."""
    m = _RUN_ON.match(text.strip())
    return bool(m and _STREET.search(m.group("street")) and _known(m.group("town").strip()))


def _a_place_alone(text: str, part: str) -> bool:
    """Whether a header line with no commas is a place: a town alone, a town by
    its postcode, an estate, or a street, a postcode and a town on one line."""
    by_postcode = bool(_POSTCODE.search(text)) and _known(part)
    return is_town(text) or by_postcode or _estate(text) or _run_on_address(text)


def _a_place(text: str, header: bool) -> bool:
    """Whether a header's piece says where someone lives: a place with its
    country ("Ipoh, Perak, Malaysia"); a town and its state ("Shah Alam,
    Selangor"); an address ending in a town HyPlug knows ("No. 8, Jalan
    Teluk Cempedak, 25050 Kuantan, Pahang"); and, at the very top, a town by
    its postcode ("58000 Kuala Lumpur") or a town alone ("Kuala Lumpur")."""
    if len(text) > _ABOUT or "@" in text or WANTS.search(text) or RANGE_RE.search(text):
        return False
    if not _POSTCODE.search(text) and (COMPANY_RE.search(text) or INSTITUTION_RE.search(text)):
        return False  # an employer's or a school's place
    parts = _parts(text)
    if "," not in text:  # one part: only at the very top
        return header and len(parts) == 1 and _a_place_alone(text, parts[0])
    countries = [p for p in parts if _COUNTRY_TAIL.fullmatch(p)]
    states = [p for p in parts if _STATE.match(p) or _COUNTRY_TAIL.fullmatch(p)]
    if ":" in text or len(countries) > 1 or len(states) > 2:
        return False  # a label of another field, or a list of countries or states (markets, branches)
    street = len(parts) > 1 and bool(_STREET.search(", ".join(parts[:-1])))
    if _COUNTRY_TAIL.search(text):
        return _known(parts[-1]) or street
    towns = len(parts) <= 4 and all(_known(p) for p in parts) and bool(_STATE.match(parts[-1]))
    return towns or (street and _known(parts[-1])) or (header and _address_abroad(text, parts))


def _address_abroad(text: str, parts: list[str]) -> bool:
    """A street with its number, and any country at the end ("12 Olaya Street, Riyadh, Saudi Arabia")."""
    named = [p for p in parts if address_country(p)]
    return (
        named == parts[-1:] and len(parts) > 1 and bool(_STREET_WORDS.search(text) and re.search(r"\d", text))
    )


def _estate(text: str) -> bool:
    """A Singapore town and its part ("Bedok Reservoir", "Jurong West"), not a street ("Bedok Close")."""
    words = text.split()
    return (
        bool(_SG_ESTATE.match(text))
        and len(words) <= 3
        and country_of(text) == "Singapore"
        and (all(w[:1].isupper() for w in words))
    )


def _with_next_lines(lines: list[Line], n: int, text: str) -> str:
    """An address that runs on over the next lines ("No 12, Jalan Contoh," /
    "47300 Petaling Jaya, Selangor"), as one quote; the lines' text as the
    CV has them, so the quote is found in it (spaces squashed)."""
    out = text
    for line in lines[n + 1 : n + 4]:
        nxt = line.text.strip()
        ends_open = not out or out.rstrip().endswith(",")
        starts_town = bool(re.match(r"\d{5}\s+\D", nxt)) or _STATE.match(nxt.rstrip(" ."))
        if line.heading or ":" in nxt or "@" in nxt or not (ends_open or starts_town):
            break
        if len(out) + len(nxt) > _ABOUT or re.search(r"\d{8,}|\d{3}[-\s]\d{3,4}\s?\d{3,4}", nxt):
            break
        out = f"{out} {nxt}".strip()
    return out


def _value(quote: str) -> str:
    """The place in a quote that may run over lines: its lines read as parts."""
    return _short_place(re.sub(r"(?<=[^,\s])\s+(?=\d{5}\s)", ", ", quote))


def location_choices(lines: list[Line]) -> list[Choice]:
    """In order: labelled addresses ("Address: ..."); a place among the
    header's contacts; places after a title in the header; a town alone at
    the top. Never a job's, a school's or a referee's place, nor a nationality or a place of birth."""
    out: list[Choice] = []
    written, lines = lines, home_lines(lines)
    referees = referee_lines(lines)
    for n, line in enumerate(lines[:60]):
        if n in referees or line.section == "experience":
            continue
        m = LOCATION_LABEL_RE.match(line.text)
        if m and not WANTS.search(line.text) and not TABLE_HEADER_RE.match(line.text):
            said = up_to_a_blank((m.group(1) or m.group(2) or "").strip(), written[n], line)
            quote = _with_next_lines(lines, n, said)
            if quote and len(quote) <= _ABOUT and "@" not in quote:
                out.append(Choice(_value(quote), quote, n, 0, _place_clues(quote, labelled=True)))
    titled: list[Choice] = []
    for n, line in enumerate(lines[:20]):
        if n in referees or line.section in ("experience", "education") or LOCATION_LABEL_RE.match(line.text):
            continue
        header = line.section == "" and n < 12
        for text in (p.strip() for p in _CONTACTS_SPLIT.split(line.text)):
            if (based := _BASED_IN.search(text)) and all(_known(p) for p in _parts(based.group(1))):
                quote = based.group(1).strip()
                out.append(Choice(_short_place(quote), quote, n, 0, _place_clues(quote, labelled=True)))
                continue
            if _headline(text):
                if n < 8 and _COUNTRY_TAIL.search(text) and (places := _places_after_title(text, line)):
                    clues = _place_clues(places, titled=True)
                    titled.append(Choice(_short_place(places), places, n, 2, clues))
                continue
            if _a_place(text, header):
                quote = _with_next_lines(lines, n, text) if text == line.text and text.endswith(",") else text
                tier = 1 if "," in quote else 3  # a town alone after the places with their state
                out.append(Choice(_value(quote), quote, n, tier, _place_clues(quote)))
    out.extend(_linkedin_city(lines))
    # "Data Analyst, Kuala Lumpur, Malaysia": only when the header gives no
    # address, even one HyPlug cannot place ("No 12, Jalan Contoh, Petaling Jaya").
    if titled and not any(_an_address(p.strip()) for x in lines[:12] for p in _CONTACTS_SPLIT.split(x.text)):
        out.extend(titled)
    # Never one the server refuses (documents/place.go): it would keep the AI from reading the place.
    return ordered([c for c in out if reads_as_place(c.value)])


def _linkedin_city(lines: list[Line]) -> list[Choice]:
    """A LinkedIn profile's place, the line before its Summary or Experience
    (after the sidebar, the name and the headline): "Singapore"."""
    if not linkedin_marked(lines):
        return []
    at = next(
        (
            n
            for n, x in enumerate(lines[:40])
            if x.heading
            and x.section in ("experience", "other")
            and heading_key(x.text) in ("summary", "about", "experience")
        ),
        None,
    )
    if not at or lines[at - 1].heading:
        return []
    text = lines[at - 1].text.strip()
    if len(text) > _ABOUT or not all(_known(p) for p in _parts(text)):
        return []
    return [Choice(_value(text), text, at - 1, 3, _place_clues(text))]


def _place_clues(text: str, labelled: bool = False, titled: bool = False) -> dict[str, float]:
    return {
        "labelled": float(labelled),
        "titled": float(titled),
        "postcode": float(bool(re.search(r"\b\d{4,6}\b", text))),
        "country": float(bool(_COUNTRY_TAIL.search(text))),
        "parts": min(text.count(",") + 1, 6) / 6,
    }


def location(lines: list[Line]) -> tuple[str, str] | None:
    return first(location_choices(lines))


def _an_address(text: str) -> bool:
    """A piece with a comma and an address's number ("No 12, Jalan Contoh,
    47810 Petaling Jaya"), or one naming a country that no title leads."""
    if "," not in text or EMAIL_RE.search(text):
        return False
    return bool(re.search(r"\d", text)) or (bool(_COUNTRY_TAIL.search(text)) and not _headline(text))


def _places_after_title(text: str, line: Line) -> str | None:
    """The places after a title ("Data Analyst, Kuala Lumpur, Malaysia",
    "Nurse, Pune, Maharashtra, India"): a town or state and then its country,
    every part one HyPlug knows. Not a title with a country alone ("Head of
    Sales, Singapore": often the market covered), nor an employer ("Engineer,
    Grab, Singapore", "Engineer at Grab, Singapore"), a field, a wish or a
    second country, nor a job's line (in the work history, or dated), nor a
    wish or a label before the title ("Seeking: Data Analyst, Kuala Lumpur,
    Malaysia", "Aspiring Data Analyst, ...", "Objective: ..."): the job she
    would like or applies for, and where."""
    if re.search(r"\s(?:at|@)\s", text) or line.section == "experience" or RANGE_RE.search(line.text):
        return None
    title, *towns, country = (p.strip() for p in text.split(","))
    # "Aspiring" here only: where she lives still reads the line's places, as before (residence.py).
    if ":" in title or WANTS.search(text) or re.search(r"(?i)\baspiring\b", text):
        return None
    if not towns or not (_COUNTRY_TAIL.search(country) and is_town(country)):
        return None
    if any(_COUNTRY_TAIL.search(p) or not is_town(p) for p in towns):
        return None
    return text.split(",", 1)[1].strip()


def _headline(text: str) -> bool:
    """A title and employer ("Regional Manager, Grab Singapore", "Engineer at
    Grab, Singapore"), not an address: it starts with a title, and has none of
    an address's numbers. A title's word inside a place's name ("Damansara
    Commercial Centre, Petaling Jaya", "Head Street, George Town") is no title."""
    return role_title(re.split(r",|\s(?:at|@)\s", text)[0]) and not re.search(r"\d", text)
