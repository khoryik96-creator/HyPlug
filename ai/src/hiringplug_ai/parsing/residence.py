"""Where a candidate lives: an ISO country code, from (in order) their
address or location line, place names near the top of the CV, or their
phone number's country code. Like Kano's check, but narrower: an employer's
"Sdn Bhd" or an address further down the CV says nothing about where the
candidate lives. Nothing found means not known (shown as NA)."""

from __future__ import annotations

import re

from .choice import Choice, first
from .contacts import DEMONYMS, NATIONALITY_RE, referee_lines
from .countries import country_named
from .layout import Line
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
# Country calling codes: the longest first (+673 before +67...).
_CALLING = {
    "+673": "BN", "+60": "MY", "+65": "SG", "+62": "ID", "+63": "PH", "+66": "TH", "+84": "VN",
    "+91": "IN", "+852": "HK", "+61": "AU", "+86": "CN", "+81": "JP", "+82": "KR", "+44": "GB",
    "+971": "AE", "+880": "BD",
}  # fmt: skip
_MY_MOBILE = re.compile(r"^\(?0?1\d\)?[\s-]?\d{3,4}[\s-]?\d{4}$")


def _place(text: str) -> tuple[str, str] | None:
    if m := COUNTRY_RE.search(text):
        return COUNTRIES[m.group(1).lower()], m.group(1)
    if m := _MY_RE.search(text) or _KL_RE.search(text):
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


# Other ways a CV names a country, and cities abroad: only to tell that a CV
# names another country than where the person lives (no nationality guessed).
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
_ELSEWHERE = {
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
    r"(?<![\w.])(" + "|".join(sorted(map(re.escape, _ELSEWHERE), key=len, reverse=True)) + r")(?![\w])", re.I
)


def _abroad(text: str) -> tuple[str, str] | None:
    """A country elsewhere an address names, or one of its cities ("Manchester, UK")."""
    m = ELSEWHERE_RE.search(text)
    return (_ELSEWHERE[m.group(1).lower()], m.group(1)) if m else None


# Calling codes HyPlug knows a country by (_CALLING), and any other "+" code: from elsewhere.
_PLUS_CODE = re.compile(r"\+\s?(\d{1,3})")


def _countries_in(text: str) -> set[str]:
    """The countries a line names, its places and phone codes ("?" for a code
    from a country not known here)."""
    found = {COUNTRIES[m.group(1).lower()] for m in COUNTRY_RE.finditer(text)}
    found |= {_ELSEWHERE[m.group(1).lower()] for m in ELSEWHERE_RE.finditer(text)}
    if _MY_RE.search(text) or _KL_RE.search(text):
        found.add("MY")
    for m in _PLUS_CODE.finditer(text):
        codes = {
            c for p, c in _CALLING.items() if m.group(1).startswith(p[1:]) or p[1:].startswith(m.group(1))
        }
        found |= codes or {"?"}
    return found


# A status that says the person is not (or not only) a citizen where they live:
# a permanent resident, or on a pass, permit or visa ("Dependant's Pass", "S
# Pass", "EP holder"). Written anywhere, even in a duty ("Processed Employment
# Pass renewals"), it stops the guess: no guess is better than a wrong one.
# "PR" and "EP" count only in capitals and as a status: labelled or on their
# own ("Status: PR", "EP (Singapore)"), held ("PR holder"), and PR after a
# country or its code ("Singapore PR", "MY PR"); not "PR campaigns", "PR
# Executive" or "Public Relations (PR)".
_PLACE_WORDS = "|".join(sorted(map(re.escape, {*COUNTRIES, *DEMONYMS}), key=len, reverse=True))
_CODES = "|".join(sorted({*COUNTRIES.values(), "UK"}))  # "MY PR", "SG PR"
_NOT_A_CITIZEN = re.compile(
    r"(?i:\bpermanent\s+residen(?:t|ce|cy)\b|\b(?:employment|dependant|dependent|work|student|residence|"
    r"resident|long[- ]term\s+visit)(?:['\u2019]?s)?\s+pass\b"
    r"|\b(?:work|working|residence|resident|employment)\s+(?:permit|visa)\b|\bvisa\s*(?:status|holder|type)\b)"
    r"|\bS[\s-]?(?:Pass|PASS)\b|(?:^|[:：]\s*)(?:PR|EP)\b(?!\s*[A-Za-z&]|-\w)|\b(?:PR|EP)\s+(?i:holder|status)\b"
    r"|\b(?:(?i:" + _PLACE_WORDS + r")|" + _CODES + r")\s*\(?PR\b"
)


def home_country(
    lines: list[Line],
    residence: tuple[str, str] | None,
    location: tuple[str, str] | None,
    phone: tuple[str, str] | None,
) -> tuple[str, str] | None:
    """The country a CV that does not state a nationality is all about: where
    the person lives, when every country the CV names, place by place and in
    its phone numbers, is that one, named on two lines or more (lived,
    studied and worked in India: Indian). Someone who has lived or worked in
    another country, or whose CV says little, is not guessed; nor is one whose
    address and phone do not say it too: "City: Jeddah", "Country: Saudi
    Arabia" is where many people live who are not Saudi."""
    if not residence or any(NATIONALITY_RE.search(x.text) or _NOT_A_CITIZEN.search(x.text) for x in lines):
        return None  # a nationality or a status written, though HyPlug cannot read it
    code, named = residence[0], []
    if all(c.value != code for c in residence_choices(lines, location, phone, fields=False)):
        return None
    for line in lines:
        found = _countries_in(line.text)
        if found - {code}:
            return None
        if found:
            named.append(line.text)
    if len(named) < 2:
        return None
    for text in named:
        if (said := COUNTRY_RE.search(text)) and COUNTRIES[said.group(1).lower()] == code:
            return code, said.group(1)
    return None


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


def _country_fields(lines: list[Line]) -> tuple[list[Choice], list[Choice]]:
    """The countries in such fields: where someone says they live, and a plain
    "Country", counted in the header or beside other particulars (an address
    in parts), never a job's, a project's or a referee's."""
    lives: list[Choice] = []
    plain: list[Choice] = []
    referees = referee_lines(lines)
    for n, line in enumerate(lines):
        if n in referees or line.section in ("experience", "education"):
            continue
        for m in _COUNTRY_FIELD.finditer(line.text):
            said = m.group(2).strip(" .")
            if not (code := country_named(said)):
                continue
            if m.group("lives"):
                lives.append(Choice(code, said, n, 0, {"labelled": 1.0}))
            elif (not line.section and n < 12) or any(
                _PARTICULAR.match(x.text) for x in lines[max(n - 2, 0) : n + 3] if x is not line
            ):
                plain.append(Choice(code, said, n, 1, {"labelled": 1.0}))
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


def residence_choices(
    lines: list[Line],
    location: tuple[str, str] | None,
    phone: tuple[str, str] | None,
    fields: bool = True,
) -> list[Choice]:
    """In order: where the CV says someone lives ("Country of residence:");
    the place in the address or location read; places on the header's
    address-like lines; a "Country:" among their particulars; the phone
    number's country code (or a Malaysian mobile's shape). Without fields,
    only the address, the header's places and the phone."""
    out, plain = _country_fields(lines) if fields else ([], [])
    if location and (found := _lives_at(location)):
        at = next((n for n, x in enumerate(lines) if location[1] in x.text), 0)
        out.append(Choice(*found, at, 0, {"from_location": 1.0}))
    for n, line in enumerate(lines[:12]):  # the CV's header, where people put their address
        if _address_like(line.text) and (found := _place(line.text)):
            out.append(Choice(*found, n, 1, {"labelled": float(bool(_LIVES.search(line.text)))}))
    out.extend(plain)
    if phone:
        number = phone[0].strip()  # as read: "(016)4282034" for a CV's "(+016)4282034"
        compact = number.replace(" ", "").replace("-", "")
        at = next((n for n, x in enumerate(lines) if phone[1] in x.text), 0)
        code = next(
            (_CALLING[p] for p in sorted(_CALLING, key=len, reverse=True) if compact.startswith(p)), None
        )
        if code is not None:
            out.append(Choice(code, number, at, 2, {"from_phone": 1.0}))
        elif _MY_MOBILE.match(number):  # 012-345 6789: a Malaysian mobile
            out.append(Choice("MY", number, at, 2, {"from_phone": 1.0, "mobile_shape": 1.0}))
    return out


def residence_country(
    lines: list[Line], location: tuple[str, str] | None, phone: tuple[str, str] | None
) -> tuple[str, str] | None:
    """(code, quote) or None: the first of residence_choices."""
    return first(residence_choices(lines, location, phone))
