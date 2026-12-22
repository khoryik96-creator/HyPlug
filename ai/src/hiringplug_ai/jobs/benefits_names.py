"""The benefits a client's text names, in English and Malay, for the check of
a reading (benefits_check.py): one the text names and nothing read does was
lost without a figure to miss ("Paid time off", "Free parking"). Only names
that are a benefit wherever they stand: "insurance" is also a client's trade
and "training" a duty of the job. Pure: unit tested.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

SNIPPET = 120

# What a benefit is called, and the words that say it. A leave with any amount of words between is not
# one of these: only the name itself.
_NAMES = [
    (
        "Annual leave",
        r"annual (?:leave|holidays?)|paid time off|\bPTO\b|vacation (?:days|leave|time)|paid vacation|"
        r"cuti (?:tahunan|rehat)",
    ),
    ("Sick leave", r"(?:paid )?sick (?:leave|days|time)|medical leave|(?-i:\bMC\b)|cuti sakit"),
    ("Hospitalisation leave", r"hospitali[sz]ation leave"),
    ("Maternity leave", r"maternity|cuti bersalin"),
    ("Paternity leave", r"paternity|cuti isteri bersalin"),
    ("Parental leave", r"parental leave|parenting leave|family leave"),
    ("Compassionate leave", r"compassionate|bereavement|funeral leave|cuti ehsan"),
    ("Marriage leave", r"marriage leave|wedding leave|cuti (?:kahwin|perkahwinan)"),
    (  # not the holiday on a king's
        "Birthday leave",
        r"(?<!['\u2019]s )birthday|birthday (?:leave|month|off)|(?:employee|staff|child)['\u2019]s birthday",
    ),
    ("Study or exam leave", r"(?:study|exam(?:ination)?) leave|cuti belajar"),
    (
        "Childcare",
        r"child\s?care[ -](?:leave|subsid\w+|support|cent(?:re|er)|allowance|benefits?|assistance|sick)|"
        r"\bcreche",
    ),
    ("Unpaid leave", r"unpaid leave|no[- ]pay leave|cuti tanpa gaji"),
    ("Public holidays", r"(?:paid|public) holidays|cuti (?:umum|am)\b"),
    ("Outpatient cover", r"out-?patient|panel (?:clinic|doctor)s?|pesakit luar"),
    (
        "Hospital cover",
        r"hospitali[sz]ation (?:and|&) surgical|(?-i:\bGHS\b)|hospital (?:cover|benefits?|plan)|"
        r"in-?patient",
    ),
    (
        "Medical insurance",
        r"(?:medical|health) (?:insurance|coverage|card|plan|benefits?)|insurans kesihatan|takaful",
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
    ("Bonus", r"\bbonus(?:es)?\b"),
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
    ("Shift allowance", r"shift (?:allowance|premium|differential)|elaun syif"),
    ("Uniform", r"uniforms? (?:provided|allowance)|(?:free|provided) uniforms?|pakaian seragam"),
    ("Background check", r"background (?:check|screening|investigation)|criminal (?:record|history)"),
    ("Reference check", r"reference checks?|semakan rujukan"),
    ("Payslips", r"pay\s?slips?|slip gaji"),
]  # fmt: skip
_COMPILED = [(name, re.compile(words, re.IGNORECASE)) for name, words in _NAMES]

_ALSO = {  # how a reading may say one in other words ("12 weeks, 4 of them unpaid")
    "Unpaid leave": re.compile(r"\bunpaid\b", re.IGNORECASE),
    "Public holidays": re.compile(r"\bholidays?\b", re.IGNORECASE),
    "Medical insurance": re.compile(r"\b(?:medical|health\w*|insur\w*)\b", re.IGNORECASE),
    "Work from home": re.compile(r"\b(?:remote\w*|home)\b", re.IGNORECASE),
    "Flexible hours": re.compile(r"\bflexi\w*", re.IGNORECASE),
    "Staff loan": re.compile(r"\bloans?\b", re.IGNORECASE),
    "Personal accident cover": re.compile(r"\baccident", re.IGNORECASE),
    "Laptop": re.compile(r"\blaptops?\b", re.IGNORECASE),
    "Uniform": re.compile(r"\buniforms?\b", re.IGNORECASE),
    "Share options": re.compile(r"\b(?:ESOP|ESOS|RSUs?|shares?|stocks?|equity)\b", re.IGNORECASE),
    "Meals": re.compile(r"\b(?:meals?|lunch|snacks?|food|cafeteria|canteen)\b", re.IGNORECASE),
    "Transport or travel": re.compile(
        r"\b(?:travel\w*|transport\w*|vehicles?|petrol|fuel|taxis?|airfares?|km|kilomet\w+)\b", re.IGNORECASE
    ),
    "Phone": re.compile(r"\b(?:tele|hand)?phones?\b", re.IGNORECASE),
    "Education support": re.compile(r"\b(?:education\w*|tuition|scholar\w*|study)\b", re.IGNORECASE),
    "Training support": re.compile(r"\b(?:training|courses?|learning)\b", re.IGNORECASE),
    "Wellness or gym": re.compile(r"\b(?:well(?:ness|-?being)|gym\w*|fitness)\b", re.IGNORECASE),
}


_BULLET = re.compile(r"^[^\w(]+\s*|^\(?\d{1,2}[.)]\s+")
_SENTENCE = re.compile(r"[.!?] |^(?:we|our|you|your|the|this|all|if|in|for|as)\b", re.IGNORECASE)
OWN_LINE = 60  # characters: a benefit on a line of its own ("Paid time off"), as in a list


@dataclass(frozen=True)
class Missing:
    line: str  # as the recruiter reads it
    where: str  # what of the text it shows
    name: str
    words: str  # what the text calls it


def _shown(line: str, at: int) -> str:
    if len(line) <= SNIPPET:
        return line
    start = max(at - SNIPPET // 3, 0)
    piece = line[start : start + SNIPPET].strip()
    return ("\u2026" if start else "") + piece + ("\u2026" if start + SNIPPET < len(line) else "")


def only_named(label: str, part: str) -> bool:
    """Whether a part of an item's value is only the item's own name ("Annual holidays" under Annual
    leave), which says nothing beside its days."""
    return any(name == label and words.fullmatch(part.strip()) for name, words in _COMPILED)


def names_in(text: str) -> list[str]:
    """The benefits the text names, for the AI to look for: it passes over one named in the middle of a
    paragraph ("bonuses, medical coverage and the provident fund") otherwise."""
    return [name for name, words in _COMPILED if words.search(text)]


def _called(words: re.Pattern[str], lines: list[str]) -> str:
    """What the text calls a benefit: the line of a list that names it, or the words alone."""
    for line in lines:
        item = _BULLET.sub("", line).rstrip(" .;,")
        alone = len(item) <= OWN_LINE and "|" not in item and not item.endswith((":", "-", "\u2013"))
        if alone and not item.isupper() and not _SENTENCE.search(item) and words.search(item):
            return item
    first = next(m.group(0) for line in lines if (m := words.search(line)) is not None)
    return first[:1].upper() + first[1:]


def names_missing(text: str, read: list[str]) -> list[Missing]:
    """The benefits the text names that nothing read does, each once, with where the text names it."""
    said = " ; ".join(read)
    lines = [" ".join(raw.split()) for raw in text.splitlines()]
    out: list[Missing] = []
    for name, words in _COMPILED:
        if words.search(said) or (name in _ALSO and _ALSO[name].search(said)):
            continue
        for said_in in lines:
            m = words.search(said_in)
            if m is not None:
                where = _shown(said_in, m.start())
                line = f"{name} is in the text but not in what was read: \u201c{where}\u201d"
                out.append(Missing(line, where, name, _called(words, lines)))
                break
    return out
