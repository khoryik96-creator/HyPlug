"""Bola looks things up in HyPlug (1.301.0).

What comes with a chat question is the recruiter's own work and what the
question names. For anything else HyPlug sends a list of what can be looked up
(TITLE) and how many more times: the AI writes what it needs in place of an
answer, a line each ("DO look up | contacts | company: Northwind Trading").
The lines go back to Go (assistant.look_up), which reads HyPlug as the person
who asks and has the question asked again with what it found.

Such a line is never shown, nor anything written beside it: an answer begun
before its facts were read may say the opposite of them.
"""

from __future__ import annotations

import re

from ..contracts import AssistantAskJob

# Go names the list with these exact words (assistant.LookUpTitle), and each
# thing found with FOUND and the look-up as written (assistant.lookedUpTitle).
TITLE = "What you can look up in HyPlug"
FOUND = "Looked up: "
AT_ONCE = 6  # look-ups one round may hold (the contract's)
LONGEST = 300  # characters of one (the contract's)

# A look-up as the AI writes it: in a list, as code or in bold too.
LINE = re.compile(
    r"^[\s>*•`-]*(?:\d+[.)]\s*)?[*`]*DO\s+look[\s_-]*up\b[*`]*\s*[|:]\s*(.*?)[\s*`]*$", re.IGNORECASE
)
FENCE = re.compile(r"^\s*(?:```|~~~)")
# A first sentence that only says it will look ("Let me check."): it says
# nothing yet, and look-ups may follow it after all.
WILL_LOOK = re.compile(
    r"^(?:(?:ok|okay|sure|alright|right|yes|got it)\b[\s,.!]*)?"
    r"(?:let me|let['\u2019]?s|i['\u2019]ll|i will|i need to|i['\u2019]m going to|i am going to|"
    r"one moment|just a|give me a|checking|looking)\b(?:[^\n.!?\u2026]|[.!?\u2026](?!\s))*$",
    re.IGNORECASE,
)

RULE = f"""HyPlug holds far more than what comes with a message: every client with its contacts, jobs, terms
of business and benefits, every candidate with their pay, and all notes, interviews, offers, placements,
fees and reports. "{TITLE}" lists what you can have looked up, with the recruiter's
own rights. When what they ask is not in what you were given, look it up before you answer: never say that
HyPlug does not show, hold or count something, nor that you have no access to it, unless a look-up said
so. To look up, write lines like these and nothing else, no word before or after them, at most {AT_ONCE}:
DO look up | contacts | company: Northwind Trading
DO look up | candidate | who: Candidate 2
Each line is "DO look up", then one thing from that list and the parts you need, written as the list
writes them; leave the other parts out. HyPlug then asks you again, with what each found under
"{FOUND}…". Answer from that: give its figures exactly as they stand, salaries, fees and rates too
(this recruiter may see them). When it says there is none, that is the answer. When several match, ask
which one is meant. When it says the recruiter's role does not show it, say so. Never tell the recruiter
about these lines or lists, and do not say that you are looking or have looked something up: just answer.
Look nothing up for what you were given already, for small talk, for a draft or for general knowledge.
Contacts at a client are "Contact 3" and so on, labels like the candidates': HyPlug shows their names.
Phone numbers and emails are never given to you: when one is asked for, write [phone of Contact 3] or
[email of Candidate 2] in its place, exactly so, and HyPlug shows the recruiter what is saved."""

# At the very end of the message: what may still be looked up changes with each
# round, so everything before it stays the same (the provider's cache).
LEFT = (
    "If what the recruiter asks is not above, you may look it up now ({left}): then write only the "
    "DO look up lines. If it is, answer."
)
NONE_LEFT = (
    "Nothing more can be looked up for this message: answer now from what is above, and say in a few "
    "words what is not there."
)

NOTHING_FOUND = "I could not find that in HyPlug. Try the full name of the client, the candidate or the job."


def listed(payload: AssistantAskJob) -> bool:
    """Whether HyPlug said what can be looked up: its own chat, and Owl's."""
    return any(s.title == TITLE for s in payload.sections)


def closing(payload: AssistantAskJob) -> str:
    """The message's last words: whether the AI may still look things up ("" where it never may)."""
    if not listed(payload):
        return ""
    left = payload.lookUps or 0
    if left <= 0:
        return NONE_LEFT
    return LEFT.format(left="once" if left == 1 else f"{left} times at most")


def split(answer: str) -> tuple[str, list[str]]:
    """The answer without its look-ups, and those as Go reads them: each
    once, at most AT_ONCE."""
    kept: list[str] = []
    lines: list[str] = []
    for line in answer.splitlines():
        m = LINE.match(line)
        if m is None:
            kept.append(line)
            continue
        asked = " ".join(m.group(1).split())[:LONGEST].strip()
        if asked and len(lines) < AT_ONCE and asked.lower() not in (known.lower() for known in lines):
            lines.append(asked)
    if len(kept) < len(answer.splitlines()):  # a fence round the lines holds nothing now
        kept = [line for line in kept if not FENCE.match(line)]
    return "\n".join(kept).strip(), lines


def may_follow(payload: AssistantAskJob, shown: str) -> bool:
    """Whether what an answer starts with may still turn into look-ups: shown
    only once more of it is written."""
    return listed(payload) and (payload.lookUps or 0) > 0 and WILL_LOOK.match(shown) is not None
