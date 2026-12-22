"""The parts of what the AI wrote for one item ("Dental: S$250 a year;
Optical: S$150 a year"): taken apart where one fact ends, never inside
brackets, and put back together without saying a thing twice and without
losing one that only looks said (benefits_answer.py). Pure: unit tested.
"""

from __future__ import annotations

import re

JOIN = "; "
_WORDS = re.compile(r"[^\W\d_]+|\d+(?:[.,]\d+)*")
_LABEL = re.compile(r"^\[?([^:;()\[\]]{1,80})[:\]]\s*(?=\S)")
# What the AI writes for an item the text does not give, said as if it were a fact.
_UNSAID = (
    r"(?:(?:amounts?|details?|figures?|limits?|value|values|coverage|rates?|terms?|duration|period|no)\s+){0,3}"
    r"(?:(?:is|are|was)\s+)?(?:not\s+(?:\w+ly\s+)?|un)"
    r"(?:stated|specified|mentioned|described|given|provided|listed|disclosed|detailed|indicated|known|clear)"
    r"(?:\s+(?:in|by|on)\s+(?:the\s+)?(?:text|client|document|file))?"
    r"|no\s+(?:\w+\s+){0,3}(?:stated|specified|mentioned|given|provided|listed)"
    r"|n\s*/?\s*a|not\s+applicable|unknown|null"
)
_PLACEHOLDER = re.compile(rf"\W*(?:{_UNSAID})\W*", re.IGNORECASE)
_ASIDE = re.compile(rf"\s*\((?:{_UNSAID})\)|,\s*(?:{_UNSAID})(?=\s*(?:$|;))", re.IGNORECASE)


def words(text: str) -> list[str]:
    return _WORDS.findall(text.lower())


def parts(text: str) -> list[str]:
    """The facts of an item: apart at each "; " or new line that is not inside brackets."""
    out: list[str] = []
    depth = start = 0
    for i, ch in enumerate(text):
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth = max(depth - 1, 0)
        elif ch == "\n" or (ch == ";" and depth == 0 and (i + 1 == len(text) or text[i + 1].isspace())):
            out.append(text[start:i])
            start, depth = i + 1, 0
    out.append(text[start:])
    return [p.strip() for p in out if p.strip()]


def label(part: str) -> str | None:
    """What a part is of: "Dental" of "Dental: S$250 a year"."""
    m = _LABEL.match(part)
    return m.group(1).strip() if m else None


def unlabelled(part: str) -> str:
    m = _LABEL.match(part)
    return part[m.end() :] if m else part


def joined(pieces: list[str]) -> str | None:
    """The pieces joined by "; ", without one an earlier piece already says whole."""
    out: list[str] = []
    for p in (p.strip().rstrip(";").rstrip() for p in pieces):
        if p and not any(within(p, q) for q in out):
            out.append(p)
    text = JOIN.join(out)
    facts = parts(text)
    names = {(label(f) or "").lower() for f in facts}  # "Health insurance" beside "Health insurance: ..."
    if any(f.lower() in names for f in facts):
        text = JOIN.join(f for f in facts if f.lower() not in names)
    return text or None


def within(part: str, text: str) -> bool:
    """Whether text says part as facts of its own: the same words as one of its facts, or as several
    of them in a row; or, for a longer part, its words in order and together inside one."""
    a = words(part)
    if not a:
        return True
    facts = [words(p) for p in parts(text)]
    for i in range(len(facts)):
        run: list[str] = []
        for fact in facts[i:]:
            run += fact
            if run == a:
                return True
            if len(run) > len(a):
                break
    return len(a) >= 4 and any(b[i : i + len(a)] == a for b in facts for i in range(len(b) - len(a) + 1))


def without_placeholders(text: str | None) -> str | None:
    """The text without what only says that the client's text does not say ("Optical: not stated")."""
    if text is None:
        return None
    kept = [_ASIDE.sub("", p).strip() for p in parts(text) if not _PLACEHOLDER.fullmatch(unlabelled(p))]
    if len(kept) == len(parts(text)) and all(k == p for k, p in zip(kept, parts(text), strict=True)):
        return text.strip() or None  # as it was written, its lines kept
    return JOIN.join(k for k in kept if k) or None


def cut_at(text: str, limit: int) -> tuple[str, str]:
    """The text in two: what fits, up to the end of a fact (or, in one fact longer than that, a word),
    and the rest. What comes over still says what it is of."""
    if len(text) <= limit:
        return text, ""
    all_parts = parts(text)
    kept: list[str] = []
    named: str | None = None
    while all_parts and len(JOIN.join([*kept, all_parts[0]])) <= limit:
        named = label(all_parts[0]) or named
        kept.append(all_parts.pop(0))
    if not kept:
        at = text.rfind(" ", 0, limit - 1)
        at = at if at > limit // 2 else limit - 1
        return text[:at].rstrip(" ,;") + "\u2026", text[at:].strip()
    whole = len(kept)  # not in the middle of a plan's facts, when most of the text still fits
    while whole and label([*kept, *all_parts][whole]) is None:
        whole -= 1
    if whole and len(JOIN.join(kept[:whole])) > limit // 2:
        kept, all_parts, named = kept[:whole], [*kept[whole:], *all_parts], None
    rest = JOIN.join(all_parts)
    if named and label(all_parts[0]) is None:
        rest = f"{named} (continued): {rest}"
    return JOIN.join(kept), rest
