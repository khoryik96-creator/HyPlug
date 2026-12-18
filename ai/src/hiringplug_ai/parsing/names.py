"""The candidate's name.

Candidates come from the top of the CV, in several shapes: a line on its own,
the start of a line shared with contacts ("SOH YONG HUAT 013-2899564") or a
title ("TAN PEI YIN Senior Oracle Engineer"), and labelled ("Name: ...").
Each must look like a person's name (CV Studio's rules: no digits, "@",
commas, address words or places; a Malay alias's one " @ " between its
words is part of the name) and not like a job title or heading.
The best candidate shares words with the email address or LinkedIn link
("siewnee84tan@..." -> "TAN SIEW NEE"); otherwise the first one wins.
"""

from __future__ import annotations

import re
from dataclasses import replace

from ..cvstudio_blind_guard import ordinary_word
from .choice import Choice, first
from .contacts import DEMONYMS
from .layout import Line, is_bullet, section_of
from .residence import is_place_name
from .vocab import COMPANY_RE, PLACES, ROLE_RE, is_town

_PARTICLES = {
    "bin",
    "binti",
    "bt",
    "bte",
    "a/l",
    "a/p",
    "s/o",  # son of, daughter of: "Saravanan s/o Krishnan"
    "d/o",
    "anak",  # Sarawak's "child of": "Jimmy anak Jengok"
    "al",
    "el",
    "de",
    "da",
    "van",
    "der",
    "von",
    "dos",
    "del",
}
_ADDRESS = re.compile(
    r"\b(?:jalan|jln|lorong|lrg|taman|kampung|kg|bandar|persiaran|lebuh|block|blok|street|road|avenue|floor|"
    r"tingkat|apartment|residenc[ey]|condominium|postcode|poskod|curriculum|vitae|resume|profile|summary|"
    r"objective|address|mobile|phone|email|nationality|personal|details|experience|education|skills|contact|"
    # labels a CV puts before a value ("LOCATION Penang", "Based in Kuala Lumpur")
    r"location|based|residing|citizenship|gender|sex|age|birth|dob|religion|race|marital|status|languages?|"
    r"salary|notice|availability|available|expected|current|references?|hobbies|interests|linkedin|github|"
    r"website|portfolio|passport|nric|ic)\b",
    re.IGNORECASE,
)
# A word of a name, which may start with an apostrophe (an Arabic letter, as in "Nur 'Aisyah").
_WORD = re.compile(r"^['’]?[^\W\d_](?:[^\W\d_]|['’.\-/])*$")
_HONORIFIC = re.compile(
    r"^(?:(?:ts|dr|ir|mr|ms|mrs|mdm|madam|en|encik|pn|puan|cik|prof|dato'?|datuk|datin|tan\s+sri|sr|hj|haji)"
    r"\.?\s+)+",
    re.IGNORECASE,
)
_POST_NOMINALS = re.compile(r",\s*[A-Z][\w®&.\- ,]*$")
# Brackets ASCII or full-width (U+FF08, U+FF09: a Chinese name before LinkedIn's), as "(Jason)".
_NICKNAME = re.compile("\\s*[(\uff08][^)\uff09]{1,30}[)\uff09]")
# The label and what parts it from the name: ":", or a Word table's cells ("Name | : | Siti").
_LABEL = re.compile(
    r"^(?:(?:full\s+)?name|contact|curriculum\s+vitae\s+(?:for|of)|resume\s+of|cv\s+of)\b(?:\s*[|:：])*\s*",
    re.I,
)
# A column gap: the name's column ends there ("LIM MEI LING   PROFILE", a Word tab).
_GAP = re.compile(r"\s{3,}|\t")
_CONTACT_SPLIT = re.compile(
    r"\s*(?:[|•·,]|\s(?=\+?\(?\d)|\b(?:phone|mobile|email|e-mail|mail|tel|hp|h/p)\b\s*[:：]?|\s(?=\S+@))",
    re.IGNORECASE,
)
# Qualifications written after a name: "Srinivas Rao PMP", "Lim Mei Ling ACCA, CPA".
_LETTERS_AFTER = (
    "PMP|CAPM|CPA|ACCA|FCCA|CFA|CIMA|CMA|CIA|CISA|CISM|CISSP|CEH|MBA|PhD|Ph\\.D|PHD|MSc|BSc|BEng|MEng|CEng|"
    "MIA|CFP|FRM|CAIA|ITIL|P\\.Eng|CIPD|CHRP|SHRM-CP|SHRM|CSCP|CPIM|CQE|CSM|PSM|LSSBB|LSSGB|CCNA|CCNP|CCIE"
)
_TRAILING_LETTERS = re.compile(rf"(?:[\s,]+(?:{_LETTERS_AFTER})\.?)+$")
# "TAN PEI YIN Senior ...", "THAM AH MENG (JORDAN) Curriculum Vitae", "TERRY GOH 60142002101",
# "IZZUDDIN NOOR CONTACT:" (a label of the column beside it, read on the same line)
_CAPS_RUN = re.compile(
    r"^((?:[A-Z][A-Z'’.\-/]*\s+){1,9}[A-Z][A-Z'’.\-/]*)(?=\s+(?:[A-Z]?[a-z]|\(|\d|[A-Z]+\s*[:：])|\s*$)"
)
_OCR_I = re.compile(r"(?<=[^\W\d_])[\]!](?=\s|$)")


def _ocr_fixed(text: str) -> str:
    """OCR reads a final "I" as "]" or "!" ("BINT]"): read it back as a letter.
    The Go grounding check treats these characters as "i" too."""
    return _OCR_I.sub(lambda m: "I" if m.string[: m.start()].split()[-1].isupper() else "i", text)


# "Koh, Siew Yee" / "TAN, PEI YIN": the surname, a comma, then the given names
# (not letters after a name: ", CPA" or ", PhD").
_SURNAME_FIRST = re.compile(
    r"^([^\W\d_][^\W\d_'’\-]*(?:\s+[^\W\d_][^\W\d_'’\-]*)?),\s*"
    r"([^\W\d_][^\W\d_'’\-]*(?:\s+[^\W\d_][^\W\d_'’\-]*){0,3})$"
)


# What follows a name after a comma without being given names: "Daniel Wong, Jr".
_SUFFIX = re.compile(r"(?i)^(?:jr|sr|ii|iii|iv)\.?$")


def _is_place(text: str) -> bool:
    """ "Penang", "KUALA LUMPUR", "Shah Alam Selangor": where someone is, not
    who (one place word alone, "Jaya" or "Alam", is also a given name)."""
    words = text.split()
    return is_place_name(text) or (len(words) > 1 and all(w.lower().strip(".,") in PLACES for w in words))


def _surname_first(text: str) -> str | None:
    """ "Koh, Siew Yee" -> "Siew Yee Koh"; None when text is not written that
    way: "Aina Rahman, Selangor" is a name and a place, "Daniel Wong, Jr" a
    name and its suffix."""
    m = _SURNAME_FIRST.match(text.strip())
    if not m:
        return None
    given = m.group(2).split()
    if any(re.fullmatch(_LETTERS_AFTER, w.strip("."), re.I) for w in given) or (
        len(given) == 1 and given[0].isupper() and len(given[0]) <= 4
    ):
        return None
    if _is_place(m.group(2)) or any(_SUFFIX.match(w) for w in given):
        return None
    return f"{m.group(2)} {m.group(1)}"


def _value(text: str) -> str:
    """The name as the profile should show it: no honorifics, letters after
    the name or nickname, in normal capitals (tidy_case); "Surname, Given" as "Given Surname"."""
    text = _HONORIFIC.sub("", _ocr_fixed(text.strip()))
    text = _surname_first(text) or text
    text = _NICKNAME.sub("", _POST_NOMINALS.sub("", text))
    text = re.sub(r"\s+", " ", text).strip(" ,.")
    text = _TRAILING_LETTERS.sub("", text).strip(" ,.") or text
    return tidy_case(text)


# Left in capitals though written all in capitals: the joiners and numerals.
_KEPT_CAPS = {"A/L", "A/P", "S/O", "D/O", "II", "III", "IV"}


def tidy_case(name: str, whole: str | None = None) -> str:
    """The name in normal capitals (1.224.3): a word written all in capitals
    keeps a capital first letter only ("DANA LIM" is "Dana Lim"). Words with a
    small letter are kept as typed (McDonald, binti), as are single letters,
    A/L, A/P, S/O, D/O, II, III and IV. A capital follows a hyphen, a full stop,
    or an apostrophe after a single first letter (Mary-Anne, J.R., O'Brien; not
    Sha'ari). In a name not written all in capitals (`whole`, the name itself
    when not given), a word of two capitals was meant: "CK Tan", "Farah (HR)".
    The same rule word for word as the API's (Go platform/personname) and the
    database's app_name_case: keep them in step (test_name_case.py)."""
    pairs = any(c.islower() for c in (name if whole is None else whole))
    return "".join(_tidy_word(w, pairs) for w in re.split(r"(\s+)", name))


def _cased(c: str) -> bool:
    return c.lower() != c.upper()


def _one(c: str, cased: str) -> str:
    """One letter for one, as Go's unicode.ToUpper/ToLower and the database's
    upper/lower: Python's lower() makes "İ" two ("i" and a dot above), Go "i"."""
    return cased if len(cased) == 1 else cased[0] if c == "İ" else c


def _tidy_word(word: str, pairs: bool) -> str:
    letters = sum(map(_cased, word))
    if any(c.islower() for c in word) or word in _KEPT_CAPS or letters < 2 or (letters == 2 and pairs):
        return word
    out, seen, prev = [], 0, ""
    for i, c in enumerate(word):
        if not _cased(c):
            out.append(c)
        elif seen == 0 or prev in "-." or (prev in "'’" and seen == 1):
            out.append(_one(c, c.upper()))
            seen += 1
        elif c == "Σ" and (i + 1 == len(word) or not _cased(word[i + 1])):
            out.append("ς")  # a Greek word ends in the final sigma ("Παπας", not "Παπασ")
            seen += 1
        else:
            out.append(_one(c, c.lower()))
            seen += 1
        prev = c
    return "".join(out)


# Joining words of a sentence, never a word of a name written in lowercase
# ("critical database environments for government").
# Not "an", "on", "to" or "in": names too ("nguyen van an", "lee on kit").
_JOINING = {
    "a",
    "and",
    "the",
    "for",
    "of",
    "at",
    "by",
    "with",
    "from",
    "into",
    "across",
    "as",
    "or",
}


def _alias_free(words: list[str]) -> list[str] | None:
    """The name's words without a Malay alias's "@" ("AHMAD BIN ALI @ ROSLI":
    the name the person is also known by, as on the identity card); None when
    "@" is anywhere else (first, last, or more than once)."""
    at = [i for i, w in enumerate(words) if w == "@"]
    if not at:
        return words
    if len(at) > 1 or at[0] in (0, len(words) - 1):
        return None
    return words[: at[0]] + words[at[0] + 1 :]


def _plausible(value: str, supported: bool) -> bool:
    parts = value.split()
    words = _alias_free(parts) or []  # none: "@" where a name has none
    # A Malay alias counts apart: the name before it is checked as any name
    # is, and the alias is a few words ("... BIN MOHD ZAINAL @ ZAINUDDIN").
    own = parts[: parts.index("@")] if "@" in parts else parts
    alias = len(parts) - len(own) - 1 if "@" in parts else 0
    if (
        not words
        or not (2 <= len(own) <= 6 or (len(own) == 1 and supported))
        or alias > 3
        or len(" ".join(own)) > 60
    ):
        return False
    if (
        any(not _WORD.match(w) or w in _JOINING for w in words)
        or _ADDRESS.search(value)
        or ROLE_RE.search(value)
    ):
        return False
    if COMPANY_RE.search(value):
        return False
    if all(w.lower().strip(".,") in PLACES for w in words) or is_town(value) or section_of(value):
        return False  # a town or an estate ("Jurong West"), never a name
    # "mindset to explore new frontiers", "outcomes with Capex/Opex ownership":
    # the end of a sentence, not a name (a name written in lowercase counts only
    # with the email's or link's backing; otherwise it starts with a capital or
    # a particle: "bin Ahmad" is the end of one written over two lines).
    lowercase = all(w.islower() for w in words) or (words[0].islower() and words[0] not in _PARTICLES)
    if not supported and lowercase:
        return False
    # "Dynamic and result-oriented": a capitalised start, then ordinary lowercase words.
    return not (words[0][0].isupper() and any(w.islower() and w.lower() not in _PARTICLES for w in words[1:]))


class _Hints:
    """The letters of the email's name, the LinkedIn link's and the file's
    ("TUCK WAIFOONG-SEEK-Profile.pdf"): names found in them win. A name
    written in full counts for a hint that shortens it ("karthi_..." for
    Karthikeyan). Words of the file name the CV keeps using are what it is
    about, not who ("Karthik_SAP_SYBASE-DBA.docx": Sybase, all through it)."""

    def __init__(
        self, email: str | None, linkedin: str | None, file_name: str | None, lines: list[Line]
    ) -> None:
        local = (email or "").split("@")[0]
        slug = (linkedin or "").rstrip("/").rsplit("/", 1)[-1]
        stem = re.sub(r"\.[A-Za-z0-9]{1,5}$", "", file_name or "")
        theirs = re.findall(r"[a-z]+", f"{local} {slug}".lower())
        filed = [w for w in re.findall(r"[a-z]+", stem.lower()) if not _keeps_using(w, lines)]
        self.words = [w for w in theirs + filed if w]
        self.letters = "".join(self.words)

    def __bool__(self) -> bool:
        return bool(self.letters)


# More lines than a name is ever on (a page header repeats it on a few pages).
_SUBJECT_LINES = 6


def _keeps_using(word: str, lines: list[Line]) -> bool:
    """Whether the CV uses the word on more lines than a name would be: the
    word itself, or one it starts with that is most of it ("DatabaseA" in the
    file name, for "Database Admin": the CV keeps using database)."""
    if len(word) < 3:
        return False
    stems = [word] + [word[:n] for n in range(max(5, (len(word) + 1) // 2 + 1), len(word))]
    # the word ("sybase"), not one it starts ("sam": "sample")
    at = re.compile(rf"\b(?:{'|'.join(re.escape(w) for w in stems)})s?\b", re.IGNORECASE)
    return sum(1 for line in lines if at.search(line.text)) > _SUBJECT_LINES


def _overlap(value: str, hints: _Hints) -> int:
    words = [re.sub(r"[^a-z]", "", w) for w in value.lower().split() if w not in _PARTICLES]
    return sum(
        1
        for w in words
        if len(w) >= 3 and (w in hints.letters or any(len(h) >= 4 and w.startswith(h) for h in hints.words))
    )


# Words that start a title after a name in capitals ("WONG KAR LEONG SENIOR ...").
_RANKS = {
    "senior",
    "snr",
    "junior",
    "chief",
    "deputy",
    "assistant",
    "asst",
    "acting",
    "vice",
    "general",
    "regional",
}
# Short words of a title before its role word ("IT MANAGER"); others that short are often surnames ("TAN").
_SHORT_FIELDS = {"IT", "HR", "QA", "QC", "UI", "UX", "SAP", "AI", "PR"}


def _caps_name(text: str) -> str | None:
    """The name a run of capitals starts with, up to the title or heading
    after it: "WONG KAR LEONG" of "WONG KAR LEONG SENIOR PROCUREMENT
    EXECUTIVE", "YUSUF BIN SALLEH" of "YUSUF BIN SALLEH NETWORK ENGINEER"
    (a title's ordinary English words before its role word go with it)."""
    m = _CAPS_RUN.match(text)
    if not m:
        return None
    spans = list(re.finditer(r"\S+", m.group(1)))
    words = [w.group(0) for w in spans]

    def titled(w: str) -> bool:
        return bool(w.lower() in _RANKS or ROLE_RE.fullmatch(w) or _ADDRESS.fullmatch(w) or section_of(w))

    cut = next((i for i, w in enumerate(words) if i and titled(w)), len(words))
    if cut < len(words):
        while cut > 2 and words[cut - 1].lower() not in _PARTICLES and ordinary_word(words[cut - 1]):
            if len(words[cut - 1]) <= 3 and words[cut - 1] not in _SHORT_FIELDS:
                break
            cut -= 1
    return m.group(1)[: spans[cut - 1].end()]


def _before_place(text: str, hints: _Hints) -> str | None:
    """The name before a place written after it on its line, as a header in
    two columns can be read ("DANA LIM Kuala Lumpur, Malaysia": "DANA LIM"):
    a place not in the name's capitals, or one the email, LinkedIn link or
    file name do not back while they back the name. None otherwise: a name
    may end in a town's words ("Muhammad Shah Alam")."""
    head, *tail = (p.strip() for p in text.split(","))
    if tail and not all(_is_place(p) or is_town(p) for p in tail):
        return None
    words = head.split()
    for k in range(min(3, len(words) - 2), 0, -1):
        name, place = " ".join(words[:-k]), " ".join(words[-k:])
        if not (is_place_name(place) or is_town(place)):
            continue
        shifted = name.isupper() and not any(w.isupper() for w in place.split())
        backed = bool(hints) and _overlap(name, hints) > 0 and _overlap(place, hints) == 0
        if shifted or backed:
            return name
    return None


def _shapes(text: str, hints: _Hints) -> list[str]:
    text = _LABEL.sub("", text).strip()
    # Beside a column gap, only the first column: the name is never across it.
    text = _GAP.split(text)[0].strip()
    # A place after the name, the gap between them lost: the name alone first.
    out = [cut] if (cut := _before_place(text, hints)) else []
    out += [text, _CONTACT_SPLIT.split(text)[0]]
    if caps := _caps_name(text):
        out.append(caps)
    return [s.strip() for s in out if s.strip()]


def _split_name(lines: list[Line], pos: int, hints: _Hints) -> list[str]:
    """A name written a word to a line at the top ("Shrishail" over "Patil"):
    both words, as one, when the second is a surname: backed by the email,
    LinkedIn or file name, or else no place, nationality, ordinary English
    word or CV heading ("Ramesh" over "Bangalore", "Malaysian" or "Overview"
    is a first name, then something else)."""
    if pos >= 5 or pos + 1 >= len(lines):
        return []
    here, under = lines[pos], lines[pos + 1]
    words = [here.text.strip(), under.text.strip()]
    if under.heading or any(len(w.split()) != 1 or not _WORD.match(w) or not w[0].isupper() for w in words):
        return []
    second = words[1]
    low = second.lower().strip(".")
    backed = bool(hints) and _overlap(second, hints) > 0
    other = (
        low in PLACES
        or low in DEMONYMS
        or is_place_name(second)
        or ordinary_word(second)
        or bool(_ADDRESS.search(second) or ROLE_RE.search(second) or section_of(second))
    )
    return [" ".join(words)] if backed or not other else []


def name_choices(
    lines: list[Line], email: str | None = None, linkedin: str | None = None, file_name: str | None = None
) -> list[Choice]:
    """Each line's name, best first by the fixed scores: 3 for each word the
    email, LinkedIn link or file name backs, 2 under a "Name" label, 1 in
    the first five lines; then the earliest."""
    hints = _Hints(email, linkedin, file_name, lines)
    out: list[tuple[int, int, Choice]] = []  # (score, position, choice)
    labelled = next(
        (i for i, x in enumerate(lines[:60]) if re.match(r"^(?:full\s+)?name\s*[:：]?\s*$", x.text, re.I)),
        None,
    )
    for pos, line in enumerate(lines[:40]):
        if line.heading or is_bullet(line.text):
            continue
        split = _split_name(lines, pos, hints)
        for shape, quote in enumerate(split + _shapes(line.text, hints)):
            value = _value(quote)
            overlap = _overlap(value, hints) if hints else 0
            if not _plausible(value, overlap > 0):
                continue
            # Inside skills or work history only with the email's or LinkedIn's backing
            # (a sidebar can put those sections above the name).
            if line.section in ("skills", "experience", "education") and not overlap:
                continue
            under_label = labelled is not None and pos == labelled + 1
            score = 3 * overlap + (2 if under_label else 0) + (1 if pos < 5 else 0)
            clues = {
                "overlap": min(overlap, 3) / 3,
                "under_label": float(under_label or bool(_LABEL.match(line.text))),
                "two_lines": float(bool(split) and shape == 0),
                "whole_line": float(quote.strip() == line.text.strip()),
                "words": min(len(value.split()), 6) / 6,
                "particle": float(any(w.lower() in _PARTICLES for w in value.split())),
                "single": float(len(value.split()) == 1),
                "caps": float(quote.isupper()),
            }
            out.append((score, pos, Choice(value, quote, pos, 0, clues)))
            break
    out.sort(key=lambda x: (-x[0], x[1]))
    return [replace(c, tier=i) for i, (_, _, c) in enumerate(out)]


def name(
    lines: list[Line], email: str | None = None, linkedin: str | None = None, file_name: str | None = None
) -> tuple[str, str] | None:
    return first(name_choices(lines, email, linkedin, file_name))
