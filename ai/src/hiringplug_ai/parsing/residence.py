"""Where a candidate lives: an ISO country code, from (in order) their
address or location line, place names near the top of the CV, or their
phone number's country code. Like Kano's check, but narrower: an employer's
"Sdn Bhd" or an address further down the CV says nothing about where the
candidate lives. Nothing found means not known (shown as NA)."""

from __future__ import annotations

import re

from .calling import calling_countries
from .choice import Choice, first
from .contacts import _CONTACTS_SPLIT, referee_lines, starts_section
from .countries import country_named
from .dates import RANGE_RE
from .layout import Line, heading_key
from .particulars import with_blanks, without_origins
from .vocab import WANTS

COUNTRIES = {
    "malaysia": "MY", "singapore": "SG", "indonesia": "ID", "philippines": "PH", "thailand": "TH",
    "vietnam": "VN", "viet nam": "VN", "india": "IN", "brunei": "BN", "hong kong": "HK",
    "australia": "AU", "china": "CN", "japan": "JP", "south korea": "KR", "taiwan": "TW",
    "united kingdom": "GB", "united states": "US", "usa": "US", "united arab emirates": "AE",
    "uae": "AE", "qatar": "QA", "saudi arabia": "SA", "bangladesh": "BD", "pakistan": "PK",
    "sri lanka": "LK", "nepal": "NP", "myanmar": "MM", "cambodia": "KH", "new zealand": "NZ",
    "canada": "CA",
}  # fmt: skip

# Malaysian states, cities and areas people write as their address.
MY_PLACES = (
    "kuala lumpur", "selangor", "penang", "pulau pinang", "johor bahru", "johor", "perak", "ipoh",
    "kedah", "kelantan", "terengganu", "pahang", "melaka", "malacca", "negeri sembilan", "seremban",
    "sabah", "kota kinabalu", "sarawak", "kuching", "putrajaya", "cyberjaya", "petaling jaya",
    "shah alam", "subang jaya", "klang", "puchong", "cheras", "ampang", "bangsar", "mont kiara",
    "damansara", "kajang", "seri kembangan", "bukit jalil", "setapak", "wangsa maju",
)  # fmt: skip

COUNTRY_RE = re.compile(
    r"\b(" + "|".join(sorted(map(re.escape, COUNTRIES), key=len, reverse=True)) + r")\b", re.I
)
_MY_RE = re.compile(
    r"\b(" + "|".join(sorted(map(re.escape, MY_PLACES), key=len, reverse=True)) + r")\b", re.I
)
_KL_RE = re.compile(r"\bKL\b")  # in capitals only
_MY_MOBILE = re.compile(r"^\(?0?1\d\)?[\s-]?\d{3,4}[\s-]?\d{4}$")


def names_malaysia(text: str) -> re.Match[str] | None:
    """A Malaysian place a text names, or "KL"."""
    return _MY_RE.search(text) or _KL_RE.search(text)


def _place(text: str) -> tuple[str, str] | None:
    if m := COUNTRY_RE.search(text):
        return COUNTRIES[m.group(1).lower()], m.group(1)
    if m := names_malaysia(text):
        return "MY", m.group(0)
    return None


def _added(location: tuple[str, str]) -> tuple[str, str] | None:
    """The country a location read adds to its quote, quoted by the quote."""
    found = _place(location[0])
    return (found[0], location[1]) if found else None


def is_place_name(text: str) -> bool:
    """Whether text is only a country, a Malaysian place or "KL" ("Kuala Lumpur", "Penang")."""
    t = text.strip(" .")
    return bool(t) and bool(COUNTRY_RE.fullmatch(t) or _MY_RE.fullmatch(t) or _KL_RE.fullmatch(t))


_LIVES = re.compile(r"(?i)\b(?:based in|lives? in|living in|located in|resides? in|address|alamat)\b")


def _address_like(text: str) -> bool:
    """A header line that says where someone is, not where they would like
    to work or whom they work for: a labelled place, or one with an address's
    digits or commas."""
    if WANTS.search(text):
        return False
    return bool(_LIVES.search(text) or re.search(r"\d|,", text))


# Other ways a CV names a country, and cities abroad: in an address, and to tell that a
# CV names another country than where the person lives (no nationality guessed: home.py).
ABROAD = {
    "uk": "GB", "u.k.": "GB", "england": "GB", "scotland": "GB", "wales": "GB",
    "u.s.": "US", "u.s.a.": "US", "america": "US",
    "germany": "DE", "france": "FR", "netherlands": "NL", "ireland": "IE", "switzerland": "CH", "italy": "IT",
    "spain": "ES", "portugal": "PT", "belgium": "BE", "austria": "AT", "sweden": "SE", "norway": "NO",
    "denmark": "DK", "finland": "FI", "poland": "PL", "russia": "RU", "turkey": "TR", "egypt": "EG",
    "south africa": "ZA", "nigeria": "NG", "kenya": "KE", "mexico": "MX", "brazil": "BR", "argentina": "AR",
    "oman": "OM", "kuwait": "KW", "bahrain": "BH", "ksa": "SA", "laos": "LA", "mauritius": "MU",
    "maldives": "MV", "macau": "MO",
}  # fmt: skip
ELSEWHERE = {
    **ABROAD, "london": "GB", "manchester": "GB", "new york": "US", "california": "US", "texas": "US",
    "dubai": "AE", "abu dhabi": "AE",
    "sharjah": "AE", "doha": "QA", "riyadh": "SA", "jeddah": "SA", "dammam": "SA", "muscat": "OM",
    "sydney": "AU", "melbourne": "AU", "brisbane": "AU", "auckland": "NZ", "toronto": "CA", "vancouver": "CA",
    "tokyo": "JP", "osaka": "JP", "seoul": "KR", "shanghai": "CN", "beijing": "CN", "shenzhen": "CN",
    "guangzhou": "CN", "jakarta": "ID",
    "bangkok": "TH", "manila": "PH", "hanoi": "VN", "ho chi minh": "VN",
    "bangalore": "IN", "bengaluru": "IN", "hyderabad": "IN", "chennai": "IN", "mumbai": "IN", "pune": "IN",
    "delhi": "IN", "noida": "IN", "gurgaon": "IN", "gurugram": "IN", "kolkata": "IN", "coimbatore": "IN",
    "karachi": "PK", "lahore": "PK", "dhaka": "BD", "colombo": "LK", "kathmandu": "NP", "yangon": "MM",
}  # fmt: skip
ELSEWHERE_RE = re.compile(
    r"(?<![\w.])(" + "|".join(sorted(map(re.escape, ELSEWHERE), key=len, reverse=True)) + r")(?![\w])", re.I
)


def _abroad(text: str) -> tuple[str, str] | None:
    """A country elsewhere an address names, or one of its cities ("Manchester, UK")."""
    m = ELSEWHERE_RE.search(text)
    return (ELSEWHERE[m.group(1).lower()], m.group(1)) if m else None


# The country a CV gives in a field of its own: "Country of residence: Kuwait",
# "City: Jeddah | Country: Saudi Arabia".
_COUNTRY_FIELD = re.compile(
    r"(?i)(?:^|[|•·,;\t]\s*|\s{3,})(?:(?P<lives>(?:current\s+)?country\s+of\s+(?:current\s+)?residen(?:ce|cy)|"
    r"(?:current|resident|residing|residence)\s+country)|country)\s*(?:[:：|\t]\s*)+([^\W\d_][^|•·,;/(\t]*)"
)
_PARTICULAR = re.compile(
    r"(?i)^\W*(?:full\s+name|name|e-?mail|phone|mobile|address|city|town|state|post(?:al\s+)?code|nationality|"
    r"citizenship|date\s+of\s+birth|dob|gender|sex|age|marital)\b"
)
# Headings of someone's own particulars, by their words ("PERSONAL PARTICULARS & PREFERENCES",
# "Contact Me"): all of these, and one of the first; not "Personal Projects" or "Emergency Contact".
_OWN = frozenset((
    "personal", "particulars", "contact", "contacts", "biodata", "bio", "profile", "peribadi", "diri",
    "candidate", "address",
))  # fmt: skip
_OWN_BESIDES = frozenset((
    "details", "detail", "information", "info", "data", "preferences", "particular", "number", "no", "email",
    "phone", "mobile", "about", "me", "my", "general", "and", "basic", "maklumat", "butiran", "s",
))  # fmt: skip
# A line of a job, a project or a course, whose country is not where someone lives.
_WORK_FIELD = re.compile(
    r"(?i)(?:^|[|•·\t]|\s{3})\W*(?:(?:current|present|last|latest|previous)\s+)?(?:company|employer|client|customer|"
    r"project|role|position(?!\s+(?:applied|desired|sought))|designation|job\s+title|duration|period|"
    r"organi[sz]ation|institut(?:e|ion)|university|school|certificat(?:e|ion)|syarikat|majikan|jawatan|projek)\b"
    r"[^:：|\t]{0,20}[:：|\t]"
)


def _own_particulars(lines: list[Line]) -> dict[int, tuple[int, int]]:
    """The lines of the header (before the first section) and of a section of
    someone's own particulars, each with where its section starts and ends."""
    out: dict[int, tuple[int, int]] = {}
    starts = [n for n, x in enumerate(lines) if starts_section(x)]
    for start, end in zip([-1, *starts], [*starts, len(lines)], strict=True):
        words = set(heading_key(lines[start].text).split()) if start >= 0 else set()
        if start < 0 or (words & _OWN and words <= _OWN | _OWN_BESIDES):
            out |= dict.fromkeys(range(start + 1, end), (start + 1, end))
    return out


def _whose_country(lines: list[Line]) -> dict[int, bool]:
    """Each line with a "Country" field, and whether it may be where the
    person lives: in the header or among someone's own particulars (an
    address in parts), never a job's, a project's, a course's or a referee's."""
    out: dict[int, bool] = {}
    referees = referee_lines(lines)
    own = _own_particulars(lines)
    for n, line in enumerate(lines):
        if not _COUNTRY_FIELD.search(line.text):
            continue
        if out.setdefault(n, n in own and n not in referees):
            start, end = own[n]
            near = lines[max(n - 2, start) : min(n + 3, end)]
            work = any(_WORK_FIELD.search(x.text) or RANGE_RE.search(x.text) for x in near)
            beside = any(_PARTICULAR.match(x.text) for x in near if x is not line)
            out[n] = not work and (n < 12 or beside)
    return out


def home_lines(lines: list[Line]) -> list[Line]:
    """The lines as they may say where the person lives: without nationalities
    and places of birth (particulars.py), nor the "Country" of a job, a
    project or a course, blanked where they were."""
    lines = without_origins(lines)
    theirs = _whose_country(lines)

    def blank(m: re.Match[str]) -> str:
        return m.group() if m.group("lives") else " " * len(m.group())

    return [
        x if theirs.get(n, True) else with_blanks(x, _COUNTRY_FIELD.sub(blank, x.text))
        for n, x in enumerate(lines)
    ]


def _country_fields(lines: list[Line]) -> tuple[list[Choice], list[Choice]]:
    """The countries in such fields: where someone says they live, and their plain "Country"."""
    lives: list[Choice] = []
    plain: list[Choice] = []
    referees = referee_lines(lines)
    for n, line in enumerate(lines):
        for m in _COUNTRY_FIELD.finditer(line.text) if n not in referees else ():
            said = m.group(2).strip(" .")
            if code := country_named(said):
                out, tier = (lives, 0) if m.group("lives") else (plain, 3)
                out.append(Choice(code, said, n, tier, {"labelled": 1.0}))
    return lives, plain


def address_country(address: str) -> tuple[str, str] | None:
    """The country an address ends in, when that is plainly one ("Kampala,
    Uganda"): any country, but Georgia, a US state too ("Atlanta, Georgia")."""
    last = address.rsplit(",", 1)[-1].strip(" .")
    code = country_named(last)
    return (code, last) if code and code != "GE" else None


def _lives_at(location: tuple[str, str]) -> tuple[str, str] | None:
    """The country of the location read: the one its quote names, else the
    one it adds to it ("Tampines": "Tampines, Singapore"). The country the
    address ends in wins over a place in a street's name ("12 Penang Road,
    Muscat, Oman"), not over another part ("Singapore, Malaysia")."""
    found = _place(location[1]) or _abroad(location[1]) or _added(location)
    last = address_country(location[1])
    if found and last and found[0] != last[0]:
        parts = [p.strip(" .").lower() for p in location[1].split(",")]
        return found if found[1].lower() in parts else last
    return found or last


def _header_country(text: str, phone: frozenset[str]) -> tuple[str, str] | None:
    """The country a header's "City, Country" ends in ("Amman, Jordan |
    +962 ..."), when the phone number is that country's too, or the city has
    its name ("Kuwait City, Kuwait"): "Smith, Kenya" may be a name."""
    for piece in (p.strip() for p in _CONTACTS_SPLIT.split(text)):
        if "," not in piece or WANTS.search(piece) or not (found := address_country(piece)):
            continue
        city = piece.rsplit(",", 2)[-2].strip().lower()
        if found[0] in phone or city in (found[1].lower(), f"{found[1].lower()} city"):
            return found
    return None


def residence_choices(
    lines: list[Line],
    location: tuple[str, str] | None,
    phone: tuple[str, str] | None,
    fields: bool = True,
) -> list[Choice]:
    """In order: where the CV says someone lives ("Country of residence:");
    the place in the address or location read; places on the header's
    address-like lines; the phone number's country code (or a Malaysian
    mobile's shape); a "Country:" among their particulars. Never a
    nationality's or a place of birth's. Without fields, only the address,
    the header's places and the phone."""
    lines = home_lines(lines)
    out, plain = _country_fields(lines) if fields else ([], [])
    number = phone[0].strip() if phone else ""  # as read: "(016)4282034" for a CV's "(+016)4282034"
    codes = calling_countries(number)
    if location and (found := _lives_at(location)):
        at = next((n for n, x in enumerate(lines) if location[1] in x.text), 0)
        out.append(Choice(*found, at, 0, {"from_location": 1.0}))
    for n, line in enumerate(lines[:12]):  # the CV's header, where people put their address
        found = _place(line.text) if _address_like(line.text) else None
        if found or (not line.section and (found := _header_country(line.text, codes))):
            out.append(Choice(*found, n, 1, {"labelled": float(bool(_LIVES.search(line.text)))}))
    if phone:
        at = next((n for n, x in enumerate(lines) if phone[1] in x.text), 0)
        if len(codes) == 1:
            out.append(Choice(next(iter(codes)), number, at, 2, {"from_phone": 1.0}))
        elif _MY_MOBILE.match(number):  # 012-345 6789: a Malaysian mobile
            out.append(Choice("MY", number, at, 2, {"from_phone": 1.0, "mobile_shape": 1.0}))
    return out + plain


def residence_country(
    lines: list[Line], location: tuple[str, str] | None, phone: tuple[str, str] | None
) -> tuple[str, str] | None:
    """(code, quote) or None: the first of residence_choices."""
    return first(residence_choices(lines, location, phone))
