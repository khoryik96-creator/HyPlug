"""The benefits a client's text names, in English and Malay, for the check of
a reading (benefits_check.py): one the text names and nothing read does was
lost without a figure to miss ("Paid time off", "Free parking"). Only names
that are a benefit wherever they stand: "insurance" is also a client's trade
and "training" a duty of the job. Pure: unit tested.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass

from .benefits_pay import masked

SNIPPET = 120

# What a benefit is called, and the words that say it. A leave with any amount of words between is not
# one of these: only the name itself.
_NAMES = [
    (
        "Annual leave",
        r"annual (?:leave|holidays?)|(?:paid|generous|flexible|unlimited) time[- ]off"
        r"(?! (?:after|when|following|to)\b)|time[- ]off benefits?|"
        r"\bPTO\b|vacation (?:days|leave|time)|paid vacation|\bcuti (?:tahunan|rehat)",
    ),
    (  # not what an insurance pays for days ill ("manfaat cuti sakit")
        "Sick leave",
        r"(?:paid )?sick (?:leave|days|time)|medical leave|(?-i:\bMC\b)|"
        r"\b(?<!manfaat )(?<!faedah )cuti sakit",
    ),
    ("Hospitalisation leave", r"hospitali[sz]ation leave"),
    (  # not the care a plan gives a mother
        "Maternity leave",
        r"maternity(?! (?:care|programmes?|programs?|hospital|wards?|clinics?|cover\w*|insurance|expenses|"
        r"fees|charges|claims?))|\bcuti bersalin",
    ),
    ("Paternity leave", r"paternity|\bcuti isteri bersalin"),
    ("Parental leave", r"parental leave|parenting leave|family leave"),
    ("Compassionate leave", r"compassionate|bereavement|funeral leave|\bcuti ehsan"),
    ("Marriage leave", r"marriage leave|wedding leave|\bcuti (?:kahwin|perkahwinan)"),
    ("Adoption leave", r"adoption leave|\bcuti anak angkat"),
    (  # not the holiday on a king's
        "Birthday leave",
        r"(?<!['\u2019]s )(?<!last )(?<!next )birthday|birthday (?:leave|month|off)|"
        r"(?:employee|staff|child)['\u2019]s birthday",
    ),
    ("Study or exam leave", r"(?:study|exam(?:ination)?) leave|\bcuti belajar"),
    (
        "Childcare",
        r"child\s?care[ -](?:leave|subsid\w+|support|cent(?:re|er)|allowance|benefits?|assistance|sick)|"
        r"\bcreche",
    ),
    ("Unpaid leave", r"unpaid leave|no[- ]pay leave|\bcuti tanpa gaji"),
    ("Public holidays", r"(?:paid|public) holidays|\bcuti (?:umum|am)\b"),
    ("Outpatient cover", r"out-?patient(?! status)|panel (?:clinic|doctor)s?|pesakit luar"),
    (
        "Hospital cover",
        r"hospitali[sz]ation (?:and|&) surgical|(?-i:\bGHS\b)|hospital (?:cover|benefits?|plan)|"
        r"in-?patient",
    ),
    (
        "Medical insurance",
        r"(?:medical|health) (?:insurance|coverage|card|plan|benefits?)|insurans kesihatan|takaful|"
        r"(?:medical|health)(?:(?:,| and| &|/) ?(?:and )?(?:dental|optical|vision|life|disability)){1,4} "
        r"(?:insurance|coverage|cover|plans?|benefits?)",
    ),
    ("Dental", r"\bdental|\bdentist|pergigian"),
    (
        "Optical",
        r"\boptical|\bvision (?:care|plan|coverage|insurance)|spectacles|eye care|eyewear|cermin mata",
    ),
    ("Life insurance", r"(?:term|group) life|life (?:insurance|assurance|cover)|insurans nyawa"),
    ("Personal accident cover", r"personal accident|accident (?:insurance|cover)|kemalangan diri"),
    ("Critical illness cover", r"critical illness|penyakit kritikal"),
    ("Disability cover", r"(?:long|short)[- ]term disability|disability (?:insurance|income|cover)"),
    ("Health screening", r"health (?:screening|check-?ups?\b)|medical check-?up|pemeriksaan kesihatan"),
    (
        "13th month or AWS",
        r"1[34](?:\.5)?th[- ]month|annual wage supplement|contractual bonus|bonus kontrak|"
        r"(?-i:\bAWS\b)(?=[^\n]{0,30}(?:bonus|month|\bVB\b|variable|,|;|$))",
    ),
    ("Performance bonus", r"(?:performance|variable|kpi|discretionary)[- ]bonus(?:es)?|bonus prestasi"),
    (
        "Bonus",
        r"\b(?<!performance )(?<!variable )(?<!kpi )(?<!discretionary )bonus(?:es)?\b"
        r"(?! (?:slips?|prestasi))",
    ),
    ("Four-day week", r"\b(?:four|4)[- ]day (?:work(?:ing)?[- ]?)?weeks?|summer hours"),
    (  # not the "... Services Commission" that hires, or a "Pay Commission"
        "Commission",
        r"(?<!Pay )(?<!Services )(?:(?-i:\bcommissions?\b)|"
        r"\bcommissions?\b(?= *(?:scheme|plan|based|[:;,/]|$)))|\bkomisen\b",
    ),
    ("Gratuity", r"\bgratuity\b|\bgratuiti\b"),
    (
        "Share options",
        r"\bES[OP]S\b|share (?:options?|scheme|plan)|stock (?:options?|units?|purchase)|\bRSUs?\b",
    ),
    ("EPF", r"\bEPF\b|\bKWSP\b|provident fund"),
    ("SOCSO", r"\bSOCSO\b|\bPERKESO\b"),
    ("CPF", r"\bCPF\b"),
    ("Retirement plan", r"401\s?\(?k\)?|\bpension\b|retirement (?:plan|savings|scheme)|\bpencen\b"),
    ("Parking", r"\bparking\b|tempat letak kereta"),
    (
        "Meals",
        r"(?:meal|lunch|food) (?:allowance|subsid\w+|coupons?|vouchers?|provided)|free (?:meals|lunch|"
        r"breakfast|snacks)|elaun makan",
    ),
    (
        "Transport or travel",
        r"(?:transport(?:ation)?|travel(?:l?ing)?|petrol|fuel|car|commuter) (?:allowance|subsid\w+|"
        r"claims?|benefits?)|mileage|elaun perjalanan",
    ),
    ("Phone", r"(?:hand|mobile |tele)?phone (?:allowance|claims?|subsid\w+|bill)|elaun telefon"),
    (
        "Language allowance",
        r"(?:language|mandarin|cantonese|japanese|korean|dialect|bilingual) (?:speak\w+ )?(?:allowance|"
        r"incentive)|elaun bahasa",
    ),
    (
        "Housing",
        r"(?:housing|accommodation|rental) (?:allowance|subsid\w+|provided|assistance)|hostel|"
        r"elaun (?:perumahan|sewa)",
    ),
    ("Relocation", r"relocation (?:allowance|assistance|package|support|benefits?)"),
    ("Laptop", r"company laptop|laptop (?:provided|allowance)|\bBYOD\b"),
    (
        "Wellness or gym",
        r"\bgym\b|wellness (?:allowance|programme?|benefits?|claims?)|fitness (?:allowance|subsid\w+|"
        r"reimbursement)",
    ),
    ("Employee assistance", r"employee assistance|counsell?ing (?:service|session|support)s?|\bEAP\b"),
    (
        "Education support",
        r"(?:tuition|education) (?:assistance|reimbursement|allowance|fees?|subsid\w+)|scholarships?|"
        r"biasiswa",
    ),
    (
        "Training support",
        r"training (?:allowance|sponsorship|budget|provided)|(?:sponsored|paid) (?:training|courses?)",
    ),
    (
        "Staff loan",
        r"(?:staff|housing|car|interest[- ]free|study) loans?|kemudahan pinjaman|"
        r"pinjaman (?:perumahan|kenderaan|kereta|peribadi)",
    ),
    ("Staff discount", r"(?:staff|employee) (?:discounts?|purchase)|diskaun"),
    (
        "Work from home",
        r"work(?:ing)? from home|\bWFH\b|\bhybrid\b(?! (?:cloud|mode|support|system|car|vehicle))|"
        r"remote work\w*|telework\w*|telecommut\w*|bekerja dari rumah",
    ),
    (
        "Flexible hours",
        r"flexi(?:ble)?[- ](?:working )?(?:hours|time|work\w*)|flexitime|waktu (?:kerja )?fleksi\w*",
    ),
    ("Overtime", r"\bovertime (?:pay|rate|claims?|allowance)|\bOT (?:pay|rate|claims?)|kerja lebih masa"),
    (  # "Detention, Breakdown, Layover and Short Haul pay"
        "Standby, call-out or detention pay",
        r"\b(?:detention|breakdown|layover|stand-?by|on[- ]call|call[- ]?out|hazard)"
        r"(?:(?:, ?(?:and )?|/| and | & | or )[\w-]+(?: [\w-]+)?){0,6} (?:pay|allowance)\b",
    ),
    ("Shift allowance", r"shift (?:allowance|premium|differential)|elaun syif"),
    ("Uniform", r"uniforms? (?:provided|allowance)|(?:free|provided) uniforms?|pakaian seragam"),
    (
        "Safety wear",
        r"safety (?:boots|shoes|footwear|wear|vests?|gear)|high[- ]vis\w*|protective (?:clothing|equipment|"
        r"gear|wear)|\bPPE\b|kasut keselamatan",
    ),
    ("Cafeteria", r"\bcafeteria\b|\bcanteen\b|\bpantry\b|\b[kc]afeteria\b|\bkantin\b"),
    ("Library", r"\blibrary\b|\bperpustakaan\b"),
    ("Prayer room", r"\bsurau\b|prayer rooms?|\bmus[ao]lla\w*"),
    (
        "Staff awards",
        r"(?:long[- ]service|service|innovation|recognition|ideas?|creativity|staff|employee) awards?|"
        r"awards? (?:for|to recogni[sz]e) [^\n.;]{0,40}\bideas?|anugerah [^\n.;]{0,30}\bidea|"
        r"anugerah (?:perkhidmatan|khidmat|pekerja)",
    ),
    ("Background check", r"background (?:check|screening|investigation)|criminal (?:record|history)"),
    ("Reference check", r"reference checks?|semakan rujukan"),
    ("Payslips", r"pay\s?slips?|slip gaji"),
]  # fmt: skip
_COMPILED = {name: re.compile(words, re.IGNORECASE) for name, words in _NAMES}

_ALSO = {  # how a reading may say one in other words ("12 weeks, 4 of them unpaid")
    "Unpaid leave": re.compile(r"\bunpaid\b", re.IGNORECASE),
    "Public holidays": re.compile(r"\bholidays?\b", re.IGNORECASE),
    "Medical insurance": re.compile(r"\b(?:medical|health\w*|insur\w*)\b", re.IGNORECASE),
    "Work from home": re.compile(r"\b(?:remote\w*|home)\b", re.IGNORECASE),
    "Flexible hours": re.compile(
        r"\bflex(?:i\w*)?\b|\b(?:start|finish)\b[^;:.]{0,30}\b(?:any ?time|between)\b", re.IGNORECASE
    ),
    "Staff loan": re.compile(r"\bloans?\b", re.IGNORECASE),
    "Personal accident cover": re.compile(r"\baccident", re.IGNORECASE),
    "Laptop": re.compile(r"\blaptops?\b", re.IGNORECASE),
    "Uniform": re.compile(r"\buniforms?\b", re.IGNORECASE),
    "Share options": re.compile(r"\b(?:ESOP|ESOS|RSUs?|shares?|stocks?|equity)\b", re.IGNORECASE),
    "Meals": re.compile(r"\b(?:meals?|lunch|snacks?|food|cafeteria|canteen)\b", re.IGNORECASE),
    "Cafeteria": re.compile(r"\b(?:cafeteria|canteen|pantry|caf[e\u00e9])\b", re.IGNORECASE),
    "Safety wear": re.compile(r"\b(?:safety|protective|boots|vests?)\b", re.IGNORECASE),
    "Prayer room": re.compile(r"\b(?:surau|prayer)\b", re.IGNORECASE),
    "Staff awards": re.compile(r"\b(?:awards?|recogni[sz]\w+)\b", re.IGNORECASE),
    "Bonus": re.compile(r"\bbonus(?:es)?\b", re.IGNORECASE),
    "Performance bonus": re.compile(r"\b(?:performance|variable|kpi|discretionary|VB)\b", re.IGNORECASE),
    "Transport or travel": re.compile(
        r"\b(?:travel\w*|transport\w*|vehicles?|petrol|fuel|taxis?|airfares?|km|kilomet\w+)\b", re.IGNORECASE
    ),
    "Phone": re.compile(r"\b(?:tele|hand)?phones?\b", re.IGNORECASE),
    "Education support": re.compile(r"\b(?:education\w*|tuition|scholar\w*|study)\b", re.IGNORECASE),
    "Training support": re.compile(r"\b(?:training|courses?|learning)\b", re.IGNORECASE),
    "Wellness or gym": re.compile(r"\b(?:well(?:ness|-?being)|gym\w*|fitness)\b", re.IGNORECASE),
}


# The row of the form that bears a benefit's name: written there, it is never in the wrong row.
_HOME = [
    (r"annual leave", {"Annual leave"}),
    (
        r"\bleave\b(?<!annual leave)",
        {
            "Sick leave", "Hospitalisation leave", "Maternity leave", "Paternity leave", "Parental leave",
            "Compassionate leave", "Marriage leave", "Adoption leave", "Birthday leave",
            "Study or exam leave", "Childcare", "Unpaid leave", "Public holidays",
        },
    ),
    (r"dental|optical", {"Dental", "Optical"}),
    (
        r"medical|insurance",
        {
            "Outpatient cover", "Hospital cover", "Medical insurance", "Life insurance", "Health screening",
            "Personal accident cover", "Critical illness cover", "Disability cover",
        },
    ),
    (r"bonus", {"Bonus", "Performance bonus", "13th month or AWS", "Gratuity", "Share options"}),
    (r"commission", {"Commission"}),
    (r"work mode|work arrangement", {"Work from home"}),
    (r"hours", {"Four-day week", "Flexible hours", "Overtime", "Shift allowance", "Public holidays"}),
    (r"special|other benefit|perks", {"EPF", "SOCSO", "CPF", "Retirement plan"}),
]  # fmt: skip
_ITS_OWN_ROW = {  # what a recruiter looks for in one row alone, so an empty one reads as "none"
    "Annual leave", "Sick leave", "Maternity leave", "Dental", "Optical", "Medical insurance",
    "Outpatient cover", "Hospital cover",
}  # fmt: skip
_PASSING = re.compile(  # a benefit named beside another thing, not given: "in addition to annual leave"
    r"(?:\b(?:in addition to|on top of|apart from|aside from|besides|other than|over and above|instead of|"
    r"separate(?:ly)? from|deducted from|same (?:\w+ )?as|using|by taking|selain(?: daripada)?|"
    r"mengikut|menggunakan)"
    r"\s+(?:[\w'\u2019]+\s+){0,2}|"
    r"\bshifts?\b[^.;\n]{0,20}\bweekends?\b[\s,&/]*(?:and|or)?\s*)$",  # "rotating shifts, weekends and"
    re.IGNORECASE,
)
_WHILE = re.compile(  # a leave named only as when: "not paid while on unpaid leave"
    r"\b(?:on|during|whilst|semasa|sedang)\s+(?:[\w'\u2019]+\s+){0,2}$", re.IGNORECASE
)
_LEAVE = re.compile(r"\b(?:leave|cuti)\b", re.IGNORECASE)
_LEFT_OUT = re.compile(  # what a rule leaves out: "not payable during ...", "Exclusions: ..."
    r"\b(?:exclud\w+|exclusions?|except(?:ing)?|(?:not|never) (?:be )?(?:payable|paid|eligible|entitled|"
    r"covered|applicable|reimbursed)|does not (?:cover|include|apply)|tidak (?:layak|dibayar|meliputi|"
    r"termasuk)|kecuali)\b",
    re.IGNORECASE,
)
_EXCLUSIONS = re.compile(  # a heading over what a policy does not cover
    r"^\W*(?:(?:general|policy|common|main|some) )?(?:exclusions?|(?:what is |what\'s )?not covered|"
    r"pengecualian)\W*$",
    re.IGNORECASE | re.MULTILINE,
)
_EXCLUDED = 3000  # characters: how far such a list goes on, at most
_NOT_EXCLUDED = re.compile(  # it ends where amounts are given again, or under another heading
    r"^(?:.*(?:\d[\d,.]*\s?%|(?:RM|MYR|S\$|\$|SGD|USD)\s?\d).*|"
    r"\s*(?![-\u2022\u25cf*]|\(?\w{1,2}[.)])[^\n.]{0,24}\b(?:benefits?|leave|allowances?|entitlements?|"
    r"claims|kemudahan|cuti|elaun)[^\n.]{0,12})$",
    re.IGNORECASE | re.MULTILINE,
)
_APART = re.compile(r"[.!?;]\s+|\n(?=\s*[^a-z\s])")  # where one sentence, or a list's line, ends
_BEFORE = 240  # characters before a name that may say it is not given


_BULLET = re.compile(r"^[^\w(]+\s*|^\(?\d{1,2}[.)]\s+")
_SENTENCE = re.compile(r"[.!?] |^(?:we|our|you|your|the|this|all|if|in|for|as)\b", re.IGNORECASE)
OWN_LINE = 60  # characters: a benefit on a line of its own ("Paid time off"), as in a list


@dataclass(frozen=True)
class Missing:
    line: str  # as the recruiter reads it
    where: str  # what of the text it shows
    name: str
    words: str  # what the text calls it


@dataclass(frozen=True)
class Item:
    """An item filled in: its label, and all that was read into it."""

    label: str
    said: str


def _given(words: re.Pattern[str], text: str, *, read: bool = False) -> Iterator[re.Match[str]]:
    """Where the text gives a benefit: not where it only names it beside another thing, or (but for
    what was read, which may say so) among what is not given."""
    out = [] if read else _excluded(text)
    for m in words.finditer(text):
        before = _APART.split(text[max(m.start() - _BEFORE, 0) : m.start()])[-1]
        beside = _PASSING.search(before) or (_LEAVE.search(m.group(0)) and _WHILE.search(before))
        if beside or (not read and _LEFT_OUT.search(before)):
            continue
        if not any(start <= m.start() < end for start, end in out):
            yield m


def _excluded(text: str) -> list[tuple[int, int]]:
    """The places of the text's lists of what is not covered."""
    out = []
    for m in _EXCLUSIONS.finditer(text):
        most = m.end() + _EXCLUDED
        after = _NOT_EXCLUDED.search(text, m.end() + 1, most)
        out.append((m.end(), after.start() if after else most))
    return out


def _shown(line: str, at: int) -> str:
    """The line, its pay never shown, cut around a place when long."""
    if len(line) > SNIPPET:
        start = max(at - SNIPPET // 3, 0)
        piece = masked(line)[start : start + SNIPPET].strip()
        return ("\u2026" if start else "") + piece + ("\u2026" if start + SNIPPET < len(line) else "")
    return masked(line)


def _line_at(text: str, m: re.Match[str]) -> str:
    """The line of the text a name stands in, to show."""
    start, end = text.rfind("\n", 0, m.start()) + 1, text.find("\n", m.end())
    line = " ".join(text[start : end if end >= 0 else None].split())
    return _shown(line, max(line.lower().find(" ".join(m.group(0).lower().split())), 0))


def only_named(label: str, part: str) -> bool:
    """Whether a part of an item's value is only the item's own name ("Annual holidays" under Annual
    leave), which says nothing beside its days."""
    return any(name == label and words.fullmatch(part.strip()) for name, words in _COMPILED.items())


def named_in(name: str, text: str) -> bool:
    """Whether what was read names a benefit, in its own words or others for it."""
    words = _COMPILED.get(name)
    if words is None:
        return False
    also = _ALSO.get(name)
    return next(_given(words, text, read=True), None) is not None or bool(also and also.search(text))


def names_in(text: str) -> list[str]:
    """The benefits the text gives, for the AI to look for: it passes over one named in the middle of a
    paragraph ("bonuses, medical coverage and the provident fund") otherwise."""
    return [name for name, words in _COMPILED.items() if next(_given(words, text), None) is not None]


def at_home(name: str, label: str) -> bool:
    """Whether an item of the form, by its label, is a benefit's own ("Dental & optical" for Dental)."""
    return any(name in names and re.search(says, label, re.IGNORECASE) for says, names in _HOME)


def _called(words: re.Pattern[str], lines: list[str]) -> str:
    """What the text calls a benefit: the line of a list that names it, or the words alone (and never
    the job's pay on the same line)."""
    for line in lines:
        item = _BULLET.sub("", line).rstrip(" .;,")
        alone = len(item) <= OWN_LINE and "|" not in item and not item.endswith((":", "-", "\u2013"))
        plain = alone and not item.isupper() and not _SENTENCE.search(item) and masked(item) == item
        if plain and next(_given(words, item), None) is not None:
            return item
    first = next(m.group(0) for line in lines if (m := next(_given(words, line), None)) is not None)
    return first[:1].upper() + first[1:]


_ANY_BONUS = re.compile(r"^(?!.*\b(?:fixed|other|misc\w*)\b).*\bbonus", re.IGNORECASE)
_LABELLED = {"Bonus": _ANY_BONUS, "Performance bonus": _ANY_BONUS}  # "Fixed bonus" is another


def _by_label(name: str, item: Item) -> bool:
    """Whether an item filled in says a benefit by its label ("14 days" under Annual leave). One of a
    label with two names ("Dental & optical") only when its value names neither."""
    if not _LABELLED.get(name, _COMPILED[name]).search(item.label):
        return False
    both = [n for n, w in _COMPILED.items() if n != name and w.search(item.label)]
    return not any(named_in(n, item.said) for n in both)


def names_missing(text: str, read: list[str], items: list[Item] | None = None) -> list[Missing]:
    """The benefits the text gives that nothing read does, each once, with where the text names it: in
    what was read, or by the label of an item filled in."""
    said = " ; ".join(read)
    out: list[Missing] = []
    lines = [" ".join(raw.split()) for raw in text.splitlines()]
    for name, words in _COMPILED.items():
        if named_in(name, said) or any(_by_label(name, item) for item in items or []):
            continue
        m = next(_given(words, text), None)
        if m is None:
            continue
        where = _line_at(text, m)
        listed = f"{name} is in the text but not in what was read: \u201c{where}\u201d"
        out.append(Missing(listed, where, name, _called(words, lines)))
    return out


def homeless(text: str, benefits: list[str], empty: list[str], filled: list[str]) -> list[str]:
    """The benefits the text gives that were read into another item than their own, which stands empty:
    dental cover named among the medical ones, with nothing under Dental & optical."""
    said = " ; ".join(benefits)
    found: dict[str, tuple[list[str], str]] = {}  # by its own row: the names, and where the text has them
    for name in (n for n in _COMPILED if n in _ITS_OWN_ROW):
        own = next((label for label in empty if at_home(name, label)), None)
        if own is None or any(at_home(name, label) for label in filled):
            continue
        m = next(_given(_COMPILED[name], text), None)
        if m is not None and next(_given(_COMPILED[name], said, read=True), None) is not None:
            found.setdefault(own, ([], _line_at(text, m)))[0].append(name)
    out = []
    for own, (names, where) in found.items():
        read = f"{' and '.join(names)} {'was' if len(names) == 1 else 'were'} read under another item"
        out.append(f"{read}, and {own} is empty: \u201c{where}\u201d")
    return out


def said_as_not_done(name: str, notes: list[str]) -> bool:
    """Whether a note on a step already tells of a name the text gives and nothing read does."""
    return any("was read as not done" in note and _COMPILED[name].search(note) for note in notes)
