"""Ways to reach a person, found in any text: phone numbers, emails, LinkedIn
profiles and messenger names, however a CV writes them (full-width digits, a
no-break hyphen, "dana (at) example.com"), and told apart from what looks like
them: dates, years, amounts, certificate and model numbers.

``Known`` holds what is known to be one person's; ``Known.spans`` says where a
text shows a way to reach them (or anyone else), so that what takes a detail
out and what checks that none is left always agree.
"""

from __future__ import annotations

import re
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field

from .parsing.contacts import ID_NUMBER_RE

Span = tuple[int, int, str]  # from, to, and what: "email", "phone", "profile link", "messenger name"

# ---------------------------------------------------------------- one writing of every character
_HIDDEN = frozenset("\u00ad\u200b\u200c\u200d\u200e\u200f\u2060\ufeff")
_DASHES = frozenset("\u2010\u2011\u2012\u2013\u2014\u2015\u2212\ufe63\uff0d")


def _plain(c: str) -> str:
    if c in _DASHES:
        return "-"
    if "\uff01" <= c <= "\uff5e":
        return chr(ord(c) - 0xFEE0)
    return " " if c in "\u00a0\u202f\u2009\u2007\u3000" else c


def folded(text: str) -> tuple[str, list[int]]:
    """The text with every dash a "-", full-width letters and digits as plain
    ones and characters nobody sees left out, and where each one came from."""
    if text.isascii():
        return text, list(range(len(text) + 1))
    out: list[str] = []
    at: list[int] = []
    for i, c in enumerate(text):
        if c not in _HIDDEN:
            out.append(_plain(c))
            at.append(i)
    return "".join(out), [*at, len(text)]


# ---------------------------------------------------------------- numbers: phone or date
# Countries by their code (E.164): one digit, two, else three.
_TWO = re.compile(r"2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]")
_THREE = re.compile(r"2[1-69]\d|3[578]\d|42[013]|5[09]\d|6[789]\d|85[02356]|88[06]|9[679]\d")
# How long a number is after its country's code, where most CVs here come from.
_LENGTHS = {
    "60": (8, 10), "65": (8, 8), "852": (8, 8), "853": (8, 8), "673": (7, 7), "62": (8, 12), "63": (8, 10),
    "66": (8, 9), "84": (9, 10), "91": (10, 10), "86": (10, 11), "886": (8, 9), "971": (8, 9), "44": (9, 11),
    "61": (9, 9), "1": (10, 10), "880": (8, 10), "94": (9, 9), "95": (7, 10), "81": (9, 10), "82": (8, 10),
}  # fmt: skip
# Written without a "0" in front at home: the number itself is all of it.
_NO_ZERO = frozenset(["65", "852", "853", "673", "1"])

SEP = r"[ \t\n().\-/·•_,:]"
_YEAR = r"(?:19|20)\d{2}"
_MONTH_DAY = r"(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?"  # 201903, 20190315
_DAY_MONTH = r"(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])"  # 15032019


_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
_MONTH_NAME = re.compile(
    r"(?<![a-z])(?:(jan|feb|mac|mar|apr|may|mei|jun|jul|aug|ogo|sep|oct|okt|nov|dec|dis)"
    r"(?:uary|ruary|uari|ruari|ch|il|e|y|ai|ust|t|tember|ober|ember|s)?\.?)(?![a-z])",
    re.I,
)
_MALAY = {"mac": "mar", "mei": "may", "ogo": "aug", "okt": "oct", "dis": "dec"}


def _months_as_numbers(text: str) -> str:
    """ "01/Sep 2015 to 31 Mac 2018" as "01/ 9  2015 to 31  3  2018"."""

    def number(m: re.Match[str]) -> str:
        name = m.group(1).lower()
        return f" {_MONTHS.index(_MALAY.get(name, name)) + 1} "

    return _MONTH_NAME.sub(number, text)


def _digits(text: str) -> str:
    return re.sub(r"\D", "", text)


def is_dates(text: str) -> bool:
    """Whether the digits of a text are dates and nothing else, whatever stands
    between them: "2015 - 2019", "04-2021 to 06-2024", "15/03/2019", "201901",
    "01 Sep 2015 to 31 Mac 2018", "01.09.15 - 30.06.18"."""
    groups = re.findall(r"\d+", _months_as_numbers(text))
    if not groups or text.strip().startswith("+"):
        return False

    def is_(shape: str, *at: int) -> bool:
        kinds = {"y": _YEAR, "m": r"0?[1-9]|1[0-2]", "d": r"0?[1-9]|[12]\d|3[01]", "s": r"\d{2}"}
        return at[-1] < len(groups) and all(
            re.fullmatch(kinds[k], groups[i]) for k, i in zip(shape, at, strict=True)
        )

    def reads(i: int) -> bool:
        if i == len(groups):
            return True
        one = any(
            re.fullmatch(shape, groups[i])
            for shape in (_YEAR + _MONTH_DAY, _DAY_MONTH + _YEAR, r"(?:0[1-9]|1[0-2])" + _YEAR)
        )
        ways = (
            (is_("y", i) or one, 1),
            (is_("ym", i, i + 1) or is_("my", i, i + 1) or is_("ms", i, i + 1), 2),  # 03/2019, 03/19
            (any(is_(shape, i, i + 1, i + 2) for shape in ("ymd", "dmy", "mdy", "dms", "mds")), 3),
        )
        return any(fits and reads(i + n) for fits, n in ways)

    return reads(0)


def _country(digits: str) -> str:
    """The country's code an international number starts with, or ""."""
    if digits[:1] in ("1", "7"):
        return digits[:1]
    if _TWO.match(digits):
        return digits[:2]
    return digits[:3] if _THREE.match(digits) else ""


def _national(code: str, rest: str) -> str:
    """What follows the country's code, without the 0 of home, when a number may be so long there."""
    rest = rest[1:] if rest.startswith("0") else rest
    low, high = _LENGTHS.get(code, (7, 12))
    return rest if code and low <= len(rest) <= high and not rest.startswith("0") and rest.strip("0") else ""


def _ends_in_years(text: str) -> bool:
    """ "+35 2019 to 2021": a figure and years, not a number to call."""
    return bool(re.search(rf"{_YEAR}\s*\)?\s*(?:-|to)\s*\(?\s*{_YEAR}\)?\s*$", text, re.I))


def _words_within(text: str) -> bool:
    """ "Mar 2019 to Jun 2021 (2 years)": words between its figures, so they
    are not one number. CV Studio writes the dash of a number as "to"."""
    within = re.search(r"\d.*\d", text, re.S)
    return within is not None and any(
        word.lower() not in ("to", "ext", "x", "o") for word in re.findall(r"[^\W\d_]+", within[0])
    )


def number_of(text: str) -> tuple[str, bool] | None:
    """A written number as (its digits without the country and the 0 of home,
    whether home writes a 0 in front); None when the text is not a phone
    number's writing: a date, too short or long, no such country."""
    text = folded(text)[0].strip()
    digits = _digits(text)
    if is_dates(text) or not digits.strip("0") or _words_within(text):
        return None
    if re.match(r"\(?\s?\+", text) or (digits.startswith("00") and len(digits) >= 11):
        if _ends_in_years(text):
            return None
        digits = digits.removeprefix("00")
        code = _country(digits)
        rest = _national(code, digits[len(code) :])
        return (rest, code not in _NO_ZERO) if rest else None
    if digits.startswith("0"):
        rest = digits[1:]
        return (rest, True) if 8 <= len(rest) <= 11 and not rest.startswith("0") else None
    for code in ("60", "65", "62", "63", "66", "84", "91", "86", "852", "853", "673", "886", "971"):
        rest = _national(code, digits[len(code) :]) if digits.startswith(code) and len(digits) >= 10 else ""
        if rest and (code != "65" or rest[0] in "3689") and (code != "60" or rest[0] in "13456789"):
            return rest, code not in _NO_ZERO
    # Whole as written at home: Singapore and Hong Kong, China, India, America.
    whole = r"[35689]\d{7}|1[3-9]\d{9}|[6-9]\d{9}|[2-9]\d{2}[2-9]\d{6}"
    return (digits, False) if re.fullmatch(whole, digits) else None


# ---------------------------------------------------------------- how a text writes them
LABEL = (
    r"(?:tel(?:ephone)?|telefon(?:\s*bimbit)?|mobile|mob|hand\s?phone|h\s?/\s?p|hp|phone|ph|cell(?:ular)?|"
    r"whats\s?app|no\.?\s*(?:tel(?:efon)?|hp)(?:\s*bimbit)?|(?:call|contact|reach|text|ring)(?:\s+(?:me|her|him))?"
    r"(?:\s+(?:at|on))?|电话|電話|手机|手機|联系电话|聯絡電話)"
)
# After a label with a colon any number is one; after the bare word only one
# that starts as a phone number does ("HP 5406 5412" is a switch).
_LABELLED = re.compile(
    rf"(?<![\w/])(?:{LABEL}(?:\s*(?:no\b\.?|num(?:ber)?\b))?\.?\s*(?P<colon>:)?|[mthpc]\s?(?P<one>[:.]))\s*"
    rf"(?P<n>\(?\+?\s?\(?\d(?:{SEP}{{0,3}}\d){{6,14}})(?![\w%]|{SEP}?\d)",
    re.I,
)
_PLUS = re.compile(
    r"(?<![\w+])\(?\+\s?\(?\d{1,3}\)?(?:(?:[ \t\n().\-/·•_]|\bto\b){0,4}\d){6,13}(?![\w%]|[.,]\d)",
    re.I,
)
# Malaysia's numbers as people write them there: 012-345 6789, 0123456789,
# 03-7890 1234, never two years ("03-2019 2021"). Then mobiles of the
# Philippines (0917 123 4567) and Indonesia (0812-3456-7890).
_HOME = re.compile(
    rf"(?<![\w.+\-])\(?(?:01\d\)?[ .\-]{{1,3}}\d{{3,4}}[ .\-]{{0,3}}\d{{4}}"
    rf"|0[3-9]\)?[ \-]{{1,3}}\d{{4}}[ \-]{{0,3}}(?!{_YEAR})\d{{4}}"
    r"|0[4-9]\)?[ \-]{1,3}\d{3}[ \-]{1,3}\d{4}|08\d\)?[ \-]{1,3}\d{3}[ \-]{0,3}\d{3}"
    r"|01\d{8,9}|09\d{2}[ \-]\d{3}[ \-]\d{4}|09\d{9}|08\d{2}[ \-]\d{3,4}[ \-]\d{3,5}|08\d{8,11})"
    r"(?![\w%]|[\-.,/]\d)"
)
# What else is numbered so: "AWB no 016-12345675", "Part no 03-7890-1234".
_NUMBERED = re.compile(
    r"\b(?:cert(?:ificate)?|id|licen[cs]e|serial|s/n|part|awb|tag|doc(?:ument)?|drawing|project|po|p/o|invoice|"
    r"ref(?:erence)?\s*no|order|policy|acc(?:oun)?t|a/c|acc|patent|tracking|model|passport|member(?:ship)?|"
    r"reg(?:istration)?|student|matric|lot|batch|ticket|case|item|sku)\b\.?\s*(?:no\b\.?|number\b|id\b|#)?\s*[:#]?\s*$",
    re.I,
)

_AT = r"(?:\s?@\s?|\s?[(\[{]\s?at\s?[)\]}]\s?)"
_DOT = r"(?:\.|\s?[(\[{]\s?dot\s?[)\]}]\s?)"
_EMAIL = re.compile(r"(?<![\w.+%\-])[\w.%+\-]+@[a-z0-9\-]+(?:\.[a-z0-9\-]+)*\.[a-z]{2,}(?![\w])", re.I)
# With "(at)", or with spaces round the "@": then only at a mail service, or after "Email:",
# as "Node.js @ Booking.com" is work (the candidate's own is known, and found either way).
_NAME = r"[\w.%+\-]+"
_HOST = r"[a-z0-9\-]+"
_SPELT = re.compile(
    rf"(?<![\w.+%\-]){_NAME}\s?[(\[{{]\s?at\s?[)\]}}]\s?{_HOST}(?:{_DOT}{_HOST})*?{_DOT}[a-z]{{2,}}(?!\w)"
    rf"|(?<![\w.+%\-]){_NAME}\s?@\s?(?:g|hot|y|rocket|proton)?(?:mail|yahoo|outlook|live|icloud|qq|163|126|me|msn)"
    r"\.\s?[a-z]{2,}(?:\.[a-z]{2})?(?!\w)"
    rf"|(?<=mail)(?:\s*(?:address|id))?\s*:\s*{_NAME}\s?@\s?{_HOST}(?:\s?\.\s?{_HOST})*\s?\.\s?[a-z]{{2,}}(?!\w)",
    re.I,
)

_WEB = r"(?<![\w.\-])(?:https?://)?(?:[a-z]{2,3}\.|www\.|m\.|web\.)?"
_REST = r"[^\s|,;)\]\"'<>]*"
# A person's own profile, and messengers, which are a person's by nature.
_PROFILE = re.compile(
    rf"{_WEB}(?:linkedin\.com/(?!(?:company|school|jobs|showcase|learning|groups|feed|posts|pulse)\b)\s?(?:in/|pub/)?"
    rf"|lnkd\.in/|wa\.me/|api\.whatsapp\.com/|t\.me/|telegram\.me/|line\.me/){_REST}",
    re.I,
)
_LINKEDIN_IN = re.compile(r"(?<![\w./\-])/?in/(?=[\w%\-]*[a-z])(?=[\w%\-]*-[\w%\-]*)[\w%\-]{6,}", re.I)
# A page anyone may run: the candidate's only when it is named for them, or stands among their own details.
_SOCIAL = re.compile(
    rf"{_WEB}(?:facebook\.com|fb\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com"
    rf"|bit\.ly|tinyurl\.com|linktr\.ee|about\.me)/(?P<who>{_REST})",
    re.I,
)
_AT_NAME = re.compile(r"(?<![\w@./])@(?P<who>\w[\w.]{3,30})(?![\w@])")
# "WeChat: danalim88", "Line ID dana.lim": a name on a messenger, never
# "WeChat mini program" or "line A320-200".
_CHAT = re.compile(
    r"(?<!\w)(?:(?:we\s?chat|weixin|微信|telegram|skype|viber|zalo|kakao(?:\s?talk)?|linked\s?in|instagram)"
    r"(?:\s*(?:id|name|handle|号)?\s*:\s*|\s+(?:id|handle)\s+|\s+)"
    r"|(?<!\w)live:|(?:line|qq|wx|ig|signal)\s*(?:id|handle)\s*:?\s*)"
    r"(?P<who>@?\w[\w.\-]{4,30})(?![\w/])",
    re.I,
)


# "WeChat ID: sunnyday", "Telegram: @sunnyday": said to be a name, whatever it is, with nothing after it.
_SAYS_NAME = re.compile(
    r"(?:\w[\w \t]*?|[^\x00-\x7f]+)\s*(?:(?:\bid|\bhandle|号)\s*:\s*@?|:\s*@)(?=[\w.\-]+$)", re.I
)
_NOTHING_MORE = re.compile(r"\s*(?:$|[|,;/)\n•·])")
# Words that follow "LinkedIn" or "WeChat" and name nobody.
_WORD = re.compile(
    r"accounts?|advertising|available|business|campaigns?|channels?|click|content|enquiries|groups|handle|"
    r"integration|learning|manager|marketing|messages?|messenger|official|payment|pages|posts|premium|"
    r"profiles?|recruiter|recruitment|request|stories|support|tables|url|website"
)

_NOT_CHAT = re.compile(r"linked|instagram|ig\b", re.I)  # a page's: theirs only when made of their name
_WORTH_A_LOOK = re.compile(r"\d{3}|@|\bat\b|/|:|chat|gram|skype|line|\d\D\d", re.I)


@dataclass(frozen=True)
class Known:
    """What is known to be one person's: phone numbers (digits, whether home
    writes a 0 in front), emails, profile names, and their own name's words."""

    phones: frozenset[tuple[str, bool]] = field(default_factory=frozenset)
    emails: frozenset[str] = field(default_factory=frozenset)
    handles: frozenset[str] = field(default_factory=frozenset)
    names: frozenset[str] = field(default_factory=frozenset)
    pages: frozenset[str] = field(default_factory=frozenset)

    @classmethod
    def of(cls, *people: Mapping[str, object], source: str = "") -> Known:
        """From what HyPlug holds of them, and from the CV they sent."""
        phones: set[tuple[str, bool]] = set()
        emails: set[str] = set()
        handles: set[str] = set()
        names: set[str] = set()
        for who in people:
            for part in re.split(r"[/,;|]|\bor\b", str(who.get("phone") or "")):
                if number := number_of(part):
                    phones.add(number)
            emails |= {m.group(0).lower() for m in _EMAIL.finditer(folded(str(who.get("email") or ""))[0])}
            handles |= _handles(str(who.get("linkedin") or ""))
            names |= set(re.findall(r"[a-z]{3,}", str(who.get("name") or "").lower()))
        text = "\n".join(ID_NUMBER_RE.sub(" ", line) for line in folded(source)[0].splitlines())
        phones |= {number for _, _, number in _written(text)}
        for m in _LABELLED.finditer(text):
            if number := _labelled(m):
                phones.add(number)
        pages: set[str] = set()
        for i, line in enumerate(text.splitlines()):
            if len(line) > 400 or not (_EMAIL.search(line) or (i < 40 and _alone(line))):
                continue
            for part in re.split(r"[|;,]|\s/\s|\s{2,}|\t", _EMAIL.sub("|", line)):
                bare = re.sub(rf"^\W*(?:{LABEL}\s*[::.]?)?\s*", "", part.strip(), flags=re.I) if part else ""
                bare = "+" + bare if "+" in part and not bare.startswith("+") else bare
                if re.fullmatch(r"[+()\d \t.\-]{8,24}", bare) and (number := number_of(bare)):
                    phones.add(number)
            pages |= {m.group("who").lower().strip("/@") for m in _SOCIAL.finditer(line)}
            # "Email | LinkedIn Profile" names nobody: only what is set out as a name, or looks like one.
            pages |= {
                m.group("who").lower().strip("/@")
                for m in _CHAT.finditer(line)
                if ":" in m.group(0) or _made_up(m.group("who"))
            }
        emails |= {
            re.sub(r"\s", "", m.group(0)).lower()
            for m in re.finditer(
                r"[\w.%+\-]+@\s?\n?\s?[a-z0-9\-]+(?:\.[a-z0-9\-]+)*\.[a-z]{2,}", text[:3000], re.I
            )
        }
        handles |= _handles(text)
        pages |= {m.group("who").lower().strip("/@") for m in _CHAT.finditer(text) if _says_name(m)}
        return cls(
            frozenset(phones),
            frozenset(emails),
            frozenset(handles),
            frozenset(names),
            frozenset(p for p in pages if p and not _WORD.fullmatch(p)),
        )

    def _of_theirs(self) -> Iterator[tuple[re.Pattern[str], str]]:
        between = r"(?:[ \t\n().\-/·•_,:]|\bto\b){0,4}"  # CV Studio writes a dash between numbers as "to"
        for number, zero in self.phones:
            body = between.join(number)
            # Its bare digits alone could be a count ("Processed 123456789 records") when home writes a 0.
            loose = rf"(?!{number}(?!\d))" if zero else ""
            yield (
                re.compile(
                    rf"(?<![\d.])(?:\(?\+?\s?\(?\d{{1,3}}\)?{between}\(?0?\)?{between}|\(?0\)?{between}|{loose}){body}(?![\d%])",
                    re.I,
                ),
                "phone",
            )
        for email in self.emails:
            local, _, domain = email.partition("@")
            spelt = _DOT.join(rf"\s?{re.escape(p)}\s?" for p in domain.split("."))
            yield (
                re.compile(rf"(?<![\w.+%\-]){re.escape(local)}(?:\s*@\s*|{_AT}){spelt}(?!\w)", re.I),
                "email",
            )
            cut = rf"(?<![\w.+%\-]){re.escape(local)}\s?@(?=\s|$)"  # its other half on the next line
            yield re.compile(cut, re.I), "email"
        for handle in self.handles:
            said = r"-\s*".join(re.escape(p) for p in handle.split("-"))
            yield re.compile(rf"(?<![\w./@\-])/?(?:in/\s*)?{said}(?![\w/\-]|\.\w)", re.I), "profile link"

    def has(self, number: str) -> bool:
        """Whether a written number is one known to be the candidate's."""
        return any(kind == "phone" and p.search(folded(number)[0]) for p, kind in self._of_theirs())

    def _theirs(self, page: str) -> bool:
        """Whether a page or a messenger name is the candidate's: it stood
        among their details, or it is made of their name ("danalim", "dana_88")."""
        page = re.sub(r"^/?in/", "", page.lower()).strip("/@.")
        if page in self.pages:
            return True
        if _WORD.fullmatch(page) or not (inside := [n for n in self.names if n in page]):
            return False
        # Their name's parts one after another, and hardly a letter more ("danalimkl"):
        # not "marketing" for Mark Ting, nor "channel" for Chan Mei Han.
        one = "|".join(sorted(map(re.escape, inside), key=len, reverse=True))
        for m in re.finditer(rf"(?:{one})(?:[._\-\d]*(?:{one}))+", page):
            parts = re.findall(one, m.group(0))
            if len(set(parts)) > 1 and len(re.findall(r"[a-z]", page)) - sum(map(len, parts)) <= 4:
                return True
        return any(len(n) > 3 and re.search(rf"(?<![a-z]){n}(?![a-z])", page) for n in inside)

    def spans(self, text: str) -> list[Span]:
        """Where the text shows a way to reach them, or anyone, in order, none within another."""
        plain, at = folded(text)
        if not _WORTH_A_LOOK.search(plain):
            return []
        out: list[Span] = []
        for start, end, kind in sorted(self._found(plain), key=lambda s: (s[0], -s[1])):
            end = start + len(plain[start:end].rstrip(" \t\n.,:;-/"))  # noqa: PLW2901
            if out and start < out[-1][1]:
                out[-1] = (out[-1][0], max(end, out[-1][1]), out[-1][2])
            elif end > start:
                out.append((start, end, kind))
        return [(at[start], at[end - 1] + 1, kind) for start, end, kind in out]

    def _found(self, plain: str) -> Iterator[Span]:
        for pattern, kind in ((_EMAIL, "email"), (_SPELT, "email"), (_PROFILE, "profile link")):
            yield from ((*m.span(), kind) for m in pattern.finditer(plain))
        for m in _LINKEDIN_IN.finditer(plain):  # "in/dana-lim-4b7a21", not "in/out-bound calls"
            if re.search(r"\d", m.group(0)) or self._theirs(m.group(0)):
                yield *m.span(), "profile link"
        for pattern, kind in ((_SOCIAL, "profile link"), (_AT_NAME, "messenger name")):
            yield from ((*m.span(), kind) for m in pattern.finditer(plain) if self._theirs(m.group("who")))
        for m in _CHAT.finditer(plain):
            other = (
                _made_up(m.group("who"))
                and not _NOT_CHAT.match(m.group(0))
                # "sunny_day" ends what is said; "Telegram: bot_api, SQL" is work.
                and (re.search(r"\d", m.group("who")) or re.match(r"\s*(?:$|[|\n])", plain[m.end() :]))
            )
            if other or _says_name(m) or self._theirs(m.group("who")):
                yield *m.span(), "messenger name"
        for pattern, kind in self._of_theirs():
            yield from ((*m.span(), kind) for m in pattern.finditer(plain))
        yield from ((start, end, "phone") for start, end, _ in _written(plain))
        yield from ((*m.span("n"), "phone") for m in _LABELLED.finditer(plain) if _labelled(m))


def _written(plain: str) -> Iterator[tuple[int, int, tuple[str, bool]]]:
    """The numbers that show what they are by themselves: "+60 12-345 6789", "012-345 6789"."""
    for m in _PLUS.finditer(plain):
        said = m.group(0)
        while said:  # what follows a number may be digits too: "+60 12-345 6789 / 2019"
            if number := number_of(said):
                yield m.start(), m.start() + len(said), number
                break
            said = re.sub(r"(?:\bto\b|\D)*\d+\D*$", "", said) if re.search(r"\d\D+\d", said) else ""
    for m in _HOME.finditer(plain):
        numbered = _NUMBERED.search(plain[max(0, m.start() - 40) : m.start()])
        if not numbered and (number := number_of(m.group(0))):
            yield *m.span(), number


def shows_phone(text: str) -> bool:
    """ "+60 12-345 6789" by itself, not "50 000 000"."""
    return next(_written(folded(text)[0]), None) is not None


def _labelled(m: re.Match[str]) -> tuple[str, bool] | None:
    """A labelled number, when it is one: "Mobile: 1200-1500 calls" is not."""
    said = m.group("n")
    number = number_of(said)
    if number is None:
        return None
    sure = "+" in said or _digits(said).startswith("0") or len(_digits(said)) >= 10
    if sure:
        return number
    if not (m.group("colon") or m.group("one")) or _from_to(said):
        return None  # "HP 5406 5412 switches", "calls by phone: 3000-4000 a month"
    counted = re.match(r"\s+(?!or\b|and\b|e-?mail)[a-z]{3,}", m.string[m.end() :])
    return None if counted else number  # "Mobile: 5000-6010 users"


def _from_to(said: str) -> bool:
    """ "3000-4000", "1200 to 1500": round figures, one up to another."""
    two = re.fullmatch(r"\(?(\d{3,5})\s*(?:-|to)\s*(\d{3,5})", said.strip(), re.I)
    if two is None:
        return False
    low, high = int(two[1]), int(two[2])
    return low < high and low % 50 == high % 50 == 0


def _says_name(m: re.Match[str]) -> bool:
    """Whether a messenger's text itself says that a name follows: "WeChat ID: sunnyday"."""
    said = m.group(0)
    return bool(
        _SAYS_NAME.match(said)
        and not _NOT_CHAT.match(said)
        and not _WORD.fullmatch(m.group("who").lower().strip("@"))
        and _NOTHING_MORE.match(m.string, m.end())
    )


def _made_up(who: str) -> bool:
    """A messenger name by its look: "danalim88", "dana_lim", 60123456789."""
    who = who.strip(".-")
    if re.fullmatch(r"[\d.\-]+", who):
        return len(_digits(who)) >= 7 and not is_dates(who) and not _from_to(who)
    return bool(
        re.fullmatch(r"@?[a-z._\-]*[a-z]{3}[a-z._\-]*\d{1,8}|@?wxid_\w+|@?[a-z]+\d*_[a-z\d]+", who, re.I)
    )


def _alone(line: str) -> bool:
    """A line that is a number, with at most its label beside it."""
    return not re.sub(rf"(?<![a-z]){LABEL}(?![a-z])|no\b|number", "", line.lower(), flags=re.I).strip(
        " +()0123456789.-:|/\t,;"
    )


def _handles(text: str) -> set[str]:
    """LinkedIn's names of people, one cut over two lines whole again, when
    each is plainly such a name and not also a word: "dana-lim-4b7a21"."""
    out = set()
    for m in re.finditer(
        r"linkedin\.com/\s*(?:in|pub)/\s*([\w\-%]+)(?:(?<=-)\s*\n\s*([\w\-%]+))?", text, re.I
    ):
        whole = (m.group(1) + (m.group(2) or "")).strip("-").lower()
        for handle in (whole, whole.rsplit("-", 1)[-1] if "-" in whole else ""):
            if re.search(r"\d", handle) and re.search(r"[a-z]", handle) and len(handle) >= 6:
                out.add(handle)
    return out
