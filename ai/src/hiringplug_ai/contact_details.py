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
from .phone_numbers import SEP, YEAR, digits_of, folded, is_dates, number_of

Span = tuple[int, int, str]  # from, to, and what: "email", "phone", "profile link", "messenger name"

# ---------------------------------------------------------------- how a text writes them
LABEL = (
    r"(?:tel(?:ephone)?|telefon(?:\s*bimbit)?|mobile|mob|hand\s?phone|h\s?/\s?p|hp|phone|ph|cell(?:ular)?|"
    r"whats\s?app|no\.?\s*(?:tel(?:efon)?|hp)(?:\s*bimbit)?|(?:call|contact|reach|text|ring)(?:\s+(?:me|her|him))?"
    r"(?:\s+(?:at|on))?|(?:联系|聯絡|联络|聯繫)?(?:电话|電話|手机|手機|方式)(?:号码|號碼|号)?)"
)
# After a label with a colon any number is one; after the bare word only one
# that starts as a phone number does ("HP 5406 5412" is a switch).
_LABELLED = re.compile(
    # "Mobile (SG):", "Mobile/WhatsApp:", "Tel No. (M)", "Contact Info:"
    rf"(?<![\w/])(?:{LABEL}(?:\s*[/&]?\s*{LABEL}){{0,2}}(?:\s*(?:no\b\.?|num(?:ber)?\b|info\b|details\b))?\.?"
    rf"(?P<tag>\s?\([a-z /]{{1,12}}\))?\s*(?P<colon>:)?|[mthpc]\s?(?P<one>[:.]))\s*"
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
    rf"(?<![\w.+\-])(?:\((?=\d{{2,4}}\)))?(?:01\d\)?[ .\-]{{1,3}}\d{{3,4}}[ .\-]{{0,3}}\d{{4}}"
    rf"|0[3-9]\)?[ \-]{{1,3}}\d{{4}}[ \-]{{0,3}}(?!{YEAR})\d{{4}}"
    r"|0[4-9]\)?[ \-]{1,3}\d{3}[ \-]{1,3}\d{4}|08\d\)?[ \-]{1,3}\d{3}[ \-]{0,3}\d{3}"
    r"|01\d{8,9}|09\d{2}\)?[ \-]{1,3}\d{3}[ \-]?\d{4}|09\d{9}|08\d{2}[ \-]\d{3,4}[ \-]\d{3,5}|08\d{8,11})"
    r"(?![\w%]|[\-.,/]\d"
    # Nor the front of a code: "0120190101-WP012345", "0123456789-X", not "-HP" or "-dl88@example.com".
    r"|[\-/](?!(?:hp?|m|o|t|w|wa)\b|[\w.]*@)(?:[a-z]{1,4}\d|(?-i:[A-Z]{1,2})(?![a-z])))",
    re.I,
)
# What else is numbered so: "AWB no 016-12345675", "Part no 03-7890-1234".
_CODED = (
    r"part|tag|doc(?:ument)?|drawing|project|po|order|policy|acc(?:oun)?t|acc|model|member|reg|student|lot|batch|"
    r"ticket|case|item|job|contract|employee|staff|claim|shipment|consignment|note|container|permit|voucher|vendor"
)
# A word people also use of themselves ("Head of Project 012-...") only with "no" or a colon.
_NUMBERED = re.compile(
    r"\b(?:(?:cert(?:ificate)?|id|licen[cs]e|serial|s/n|awb|p/o|invoice|ref(?:erence)?\s*no|a/c|patent|tracking|"
    r"passport|membership|registration|matric|sku|barcode|upc|isbn|requisition|tender)\b\.?"
    r"\s*(?:no\b\.?|number\b|id\b|#)?\s*[:#]?"
    rf"|(?:{_CODED})\b\.?\s*(?:no\b\.?|number\b|id\b|#|:)\s*:?)\s*$",
    re.I,
)
# Only digits are one after these too, in English or Malay ("CIDB 0120190101", "akaun 0123456789"); after a
# licence's or a card's with a word or two between: "CIDB Green Card", "Pendaftaran Syarikat", "ref SG".
_PAPER = (
    r"lesen|licen[cs]e|cert(?:ificate)?|sijil|pendaftaran|registration|permit|card|kad|cidb|ref(?:erence)?|"
    r"rujukan"
)
_REGISTERED = re.compile(
    rf"\b(?:(?:{_PAPER})\b\.?(?P<more>(?:[ \t]+\(?[a-z/&]+\)?){{0,2}}?)"
    r"|(?:siri|polis|insurans|akaun|account|projek|kontrak|tender|invois|resit|receipt|cukai|tax|uen|roc|rob|pekerja|pelajar|ahli|"
    r"ssm|lhdn|kwsp|epf|socso|perkeso|jkkp|dosh|niosh|jpj|bem)\b\.?)"
    r"\s*(?:\bno\b\.?|number\b|id\b|#)?\s*[:#\-]?\s*[(\[]?\s*$",
    re.I,
)
_A_PERSON = re.compile(
    rf"(?<![a-z])(?:{LABEL}|manager|officer|executive|engineer|head|director|supervisor|pegawai|pengurus|penyelia)(?![a-z])",
    re.I,
)
# And after any "<word> No." or "No. <word>", but one of these: "Office No.", "No. untuk dihubungi".
_OF_PHONES = re.compile(
    rf"(?<![a-z])(?:{LABEL}|contact\w*|fax|faks|bimbit|(?:di)?hubungi|sms|wa|we\s?chat|telegram|viber|line|zalo|hot\s?line|"
    r"emergency|kecemasan|office|pejabat|home|house|rumah|personal|peribadi|direct|main|local|other|second(?:ary)?|"
    r"alternat\w+|my|his|her|their|saya|sg|malaysian?|singapore|me|him|at|on|or|and|is|kin|waris|spouse|parents?)(?![a-z])",
    re.I,
)
_NO_OF = re.compile(
    r"(?P<before>(?:[^\W\d_][\w/&\-]*\.?[ \t]+){0,2})(?<![\w/])no(?P<dot>\.|\b)"
    r"(?P<after>(?:[ \t]*[^\W\d_][^\W\d_/&\-]*){0,3})[ \t]*[:#\-]?[ \t]*[(\[]?[ \t]*$",
    re.I,
)
_CHAT_ID = re.compile(r"(?:chat|weixin|app|viber|telegram|line|skype|zalo|kakao)\W*id\W*$", re.I)
_CODE_WORD = re.compile(rf"\b(?:{_CODED}|notification|material|claim)\s*$", re.I)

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
_THEN_ANOTHER = re.compile(
    rf"\s*(?:$|[|\n(]|[,/;]\s*(?:{LABEL}|e-?mail|we\s?chat|telegram|skype|line|viber)\b)", re.I
)
# "Managed WeChat ID: contohshop", "the shop's WeChat ID": of the work, not theirs.
_DOING = re.compile(
    r"(?:[a-z]{3,}ed|set up|ran|run|built|grew|'s|\b(?:the|for|of|our|company|shop|official))\s*$", re.I
)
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
                    rf"(?<![\d.])(?:\(?\+?\s?\(?\d{{1,3}}\)?{between}(?:\([a-z/ ]{{1,8}}\)\s?)?"
                    rf"\(?0?\)?{between}|\(?0\)?{between}|{loose}){body}(?![\d%])",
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
        """Where the text shows a way to reach them, or anyone, in order, none within another.

        One of several lines is read whole (a number may be cut over two) and
        line by line (a reader sees "019-876 5432" by itself under "PO Number:"),
        so that whoever reads it either way finds nothing left in it."""
        plain, at = folded(text)
        if not _WORTH_A_LOOK.search(plain):
            return []
        found_in = list(self._found(plain))
        if "\n" in plain:
            begins = 0
            for line in plain.split("\n"):
                found_in += [(a + begins, b + begins, kind) for a, b, kind in self._found(line)]
                begins += len(line) + 1
        out: list[Span] = []
        for start, end, kind in sorted(found_in, key=lambda s: (s[0], -s[1])):
            end = start + len(plain[start:end].rstrip(" \t\n.,:;-/"))  # noqa: PLW2901
            found = plain[start:end].lstrip()
            if found.startswith("(") and ")" not in found:  # its closing one comes after the number
                start = end - len(found) + 1  # noqa: PLW2901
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
                and (re.search(r"\d", m.group("who")) or _THEN_ANOTHER.match(plain, m.end()))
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
        before = plain[max(0, m.start() - 40) : m.start()]
        numbered = is_coded(before, bare=m.group(0).isdigit())
        if not numbered and (number := number_of(m.group(0))):
            yield *m.span(), number


def shows_phone(text: str) -> bool:
    """ "+60 12-345 6789" by itself, not "50 000 000"."""
    return next(_written(folded(text)[0]), None) is not None


def is_coded(before: str, *, bare: bool) -> bool:
    """Whether what stands before a number makes it a document's or a part's:
    "Part no", not "WeChat ID"; only digits, after "Contract" alone too, and
    after a registration's, a card's or any "<word> No." that is not a phone's."""
    if _CHAT_ID.search(before):
        return False
    if _NUMBERED.search(before) or (bare and _CODE_WORD.search(before)):
        return True
    if not bare:
        return False
    if (m := _REGISTERED.search(before)) and not _A_PERSON.search(m["more"] or ""):
        return True
    m = _NO_OF.search(before)
    named = m is not None and bool(m["before"].strip() or (m["dot"] == "." and m["after"].strip()))
    # "say no to Ali 012..." names no number: after "no" a word counts only with its dot.
    return (
        named
        and m is not None
        and not (m["after"].strip() and m["dot"] != ".")
        and not _OF_PHONES.search(m[0])
    )


def _labelled(m: re.Match[str]) -> tuple[str, bool] | None:
    """A labelled number, when it is one: "Mobile: 1200-1500 calls" is not."""
    said = m.group("n")
    number = number_of(said)
    if number is None:
        return None
    sure = "+" in said or digits_of(said).startswith("0") or len(digits_of(said)) >= 10
    if sure:
        return number
    if not (m.group("colon") or m.group("one") or m.group("tag")) or _from_to(said):
        return None  # "HP 5406 5412 switches", "calls by phone: 3000-4000 a month"
    counted = re.match(r"[ \t]+(?!or\b|and\b|e-?mail)[a-z]{3,}", m.string[m.end() :])
    return None if counted else number  # "Mobile: 5000-6010 users"


def is_labelled(before: str, said: str, after: str) -> bool:
    """Whether a number stands after its label: "Mobile/WhatsApp: 9123 4567"."""
    at, end = len(before), len(before) + len(said)
    found = _LABELLED.finditer(before + said + after)
    return any(m.start("n") < end and m.end("n") > at and _labelled(m) is not None for m in found)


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
        and not _DOING.search(m.string[max(0, m.start() - 60) : m.start()])
    )


def _made_up(who: str) -> bool:
    """A messenger name by its look: "danalim88", "dana_lim", 60123456789."""
    who = who.strip(".-")
    if re.fullmatch(r"[\d.\-]+", who):
        return len(digits_of(who)) >= 7 and not is_dates(who) and not _from_to(who)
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
