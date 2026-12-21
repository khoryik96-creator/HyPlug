"""The boolean of a Bola search, made one HyPlug's search reads (1.250.0).

The AI writes the boolean; the Candidates page's search refuses one it cannot
read (internal/platform/boolsearch). So it is read here as that search reads
it: words, "phrases", ( ), AND, OR, NOT, NEAR; then what it would refuse is
taken out: an operator with nothing on one side, empty ( ), a ( or ) without
its pair, a NEAR not between two words or phrases, more than 50 words, more
than 1,000 characters (cut between words, never inside one). Curly quotes
count as straight ones. backend/internal/platform/boolsearch/testdata/
bola_cleaned.json holds examples both sides test: this cleans each so, and
the search reads each."""

from __future__ import annotations

import unicodedata

MAX_CHARS = 1000  # the advanced search's limit
MAX_TERMS = 50  # boolsearch.MaxTerms
MAX_DEPTH = 10  # boolsearch.MaxDepth
MAX_NEAR = 20  # boolsearch.MaxNear

OPEN, CLOSE, TERM, AND, OR, NOT, NEAR = "(", ")", "term", "AND", "OR", "NOT", "NEAR"
BINARY = {AND, OR, NEAR}
CURLY = str.maketrans({"\u201c": '"', "\u201d": '"', "\u201e": '"', "\u00ab": '"', "\u00bb": '"'})
WORD_ENDS = set(' \t\r\n()",')

Token = tuple[str, str]


def clean(text: str) -> str:
    """The boolean as HyPlug's search reads it; "" when nothing is left."""
    toks = repair(lex(" ".join(text.replace("`", " ").translate(CURLY).split())))
    while toks and len(written(toks)) > MAX_CHARS:
        toks = repair(toks[:-1])  # cut between words: an unfinished one never stays
    return written(toks)


def words_of(s: str) -> list[str]:
    """The words a text search indexes: letters, digits and marks (as Go's wordsOf)."""
    out, cur = [], []
    for c in s:
        if c.isalpha() or c.isdecimal() or unicodedata.category(c).startswith("M"):
            cur.append(c)
        elif cur:
            out.append("".join(cur))
            cur = []
    if cur:
        out.append("".join(cur))
    return out


def lex(s: str) -> list[Token]:
    """Tokens as the search reads them; a quote without its pair is left out."""
    out: list[Token] = []
    i = 0
    while i < len(s):
        c = s[i]
        if c.isspace() or c == ",":
            i += 1
        elif c in "()":
            out.append((c, c))
            i += 1
        elif c == '"':
            j = s.find('"', i + 1)
            if j < 0:
                i += 1  # no closing quote: its words read as words
                continue
            phrase = " ".join(s[i + 1 : j].split())
            if words_of(phrase):
                out.append((TERM, f'"{phrase}"'))
            i = j + 1
        elif c in "-!" and (i == 0 or s[i - 1] in " (") and i + 1 < len(s) and not s[i + 1].isspace():
            out.append((NOT, NOT))
            i += 1
        elif c == "+" and (i == 0 or s[i - 1] in " ("):
            i += 1
        else:
            j = i
            while j < len(s) and s[j] not in WORD_ENDS:
                j += 1
            out.extend(word(s[i:j]))
            i = j
    return out


def word(raw: str) -> list[Token]:
    """One word as read: an operator, NEAR (none when its distance is refused), a word, or nothing."""
    up = raw.upper()
    if up in {"AND", "&&", "&"}:
        return [(AND, AND)]
    if up in {"OR", "||", "|"}:
        return [(OR, OR)]
    if up in {"NOT", "!"}:
        return [(NOT, NOT)]
    d = near(up)
    if d != 0:
        return [(NEAR, up)] if d > 0 else []  # a distance the search refuses: left out
    return [(TERM, raw)] if words_of(raw.rstrip("*")) else []


def near(up: str) -> int:
    """NEAR, NEAR/n or W/n as Go's nearWord reads it: its distance, 0 for an
    ordinary word, -1 for one the search refuses (NEAR/0, NEAR/30)."""
    if up == "NEAR":
        return 5
    if up.startswith("NEAR/"):
        n = up[5:]
    elif up.startswith("W/"):
        n = up[2:]
    else:
        return 0
    d = 0
    for c in n:
        if not "0" <= c <= "9":
            return 0
        d = d * 10 + int(c)
        if d > MAX_NEAR:
            return -1
    if n == "" and up.startswith("W/"):
        return 0  # "manager w/ SAP": w/ for "with"
    return d if n and d > 0 else -1


def repair(toks: list[Token]) -> list[Token]:
    """What the search would refuse taken out, until nothing more is."""
    toks = list(toks)
    while True:
        before = list(toks)
        toks = first_terms(toks)
        toks = paired(toks)
        toks = operands(toks)
        toks = [t for k, t in enumerate(toks) if not empty_group(toks, k)]
        if toks == before:
            return toks


def first_terms(toks: list[Token]) -> list[Token]:
    """At most MAX_TERMS words or phrases: the rest cut off."""
    n = 0
    for k, (kind, _) in enumerate(toks):
        n += kind == TERM
        if n > MAX_TERMS:
            return toks[:k]
    return toks


def paired(toks: list[Token]) -> list[Token]:
    """A ) without its ( left out, a ( without its ) closed at the end; none deeper than the search reads."""
    out, depth, deepest = [], 0, 0
    for t in toks:
        if t[0] == CLOSE:
            if depth == 0:
                continue
            depth -= 1
        elif t[0] == OPEN:
            depth += 1
            deepest = max(deepest, depth)
        out.append(t)
    out += [(CLOSE, CLOSE)] * depth
    return [t for t in out if t[0] not in {OPEN, CLOSE}] if deepest > MAX_DEPTH else out


def operands(toks: list[Token]) -> list[Token]:
    """Each AND, OR, NOT and NEAR kept only with what it needs on each side."""
    out: list[Token] = []
    for k, t in enumerate(toks):
        prev = out[-1][0] if out else None
        nxt = toks[k + 1][0] if k + 1 < len(toks) else None
        if t[0] in BINARY and (
            prev in {None, OPEN, NOT} or prev in BINARY or nxt in {None, CLOSE} or nxt in BINARY
        ):
            continue
        if t[0] == NEAR and not near_ok(out, nxt):
            continue  # NEAR only between two words or phrases: else they are both to appear
        if t[0] == NOT and (nxt in {None, CLOSE} or nxt in BINARY):
            continue
        out.append(t)
    return out


def near_ok(before: list[Token], nxt: str | None) -> bool:
    return (
        nxt == TERM and bool(before) and before[-1][0] == TERM and (len(before) < 2 or before[-2][0] != NEAR)
    )


def empty_group(toks: list[Token], k: int) -> bool:
    """( ) with nothing between: both left out."""
    return (toks[k][0] == OPEN and k + 1 < len(toks) and toks[k + 1][0] == CLOSE) or (
        toks[k][0] == CLOSE and k > 0 and toks[k - 1][0] == OPEN
    )


def written(toks: list[Token]) -> str:
    """The tokens as typed: ("data engineer" OR snowflake) AND dbt."""
    s = " ".join(t for _, t in toks)
    return s.replace("( ", "(").replace(" )", ")")
