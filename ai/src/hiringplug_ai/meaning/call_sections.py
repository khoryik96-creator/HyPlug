"""What the app's own call sections are about (Settings' call lists, and a
screening call's own fields), for the rough sort (rough_sort.py): recruiters'
shorthand (RFL, LF, NP) means little to the meaning model, sentences do. Each
section is read as a few things people say on a call about it; a sentence is
as near the section as it is to the nearest of them."""

from __future__ import annotations

SAID: dict[str, tuple[str, ...]] = {
    # A screening call (rfl and lf are Settings' items; the rest, its fields).
    "rfl": (
        "Reason for leaving: why do you want to leave your current job?",
        "There is no growth or promotion at my company.",
        "My manager left and the company is restructuring.",
    ),
    "lf": (
        "Looking for: what are you looking for in your next role?",
        "I want a bigger regional role with more exposure.",
        "Ideally a hybrid job in a stable company.",
    ),
    "current_salary": (
        "What is your current salary?",
        "I earn a basic of a number a month plus allowance and bonus.",
    ),
    "expected_salary": (
        "What salary do you expect?",
        "I am hoping for an increment, around a number.",
    ),
    "notice_period": (
        "What is your notice period?",
        "I need to give one month notice before I can start.",
    ),
    # A candidate update call.
    "interest": ("Are you still interested in the role?", "I am keen on this position."),
    "interviews": (
        "Are you interviewing anywhere else?",
        "I have an offer from another company and a second interview next week.",
    ),
    "availability": ("When can you start or come for an interview?", "I am free on Tuesday afternoon."),
    "feedback": (
        "What did you think of the interview?",
        "The manager liked the candidate's experience but wants stronger reporting skills.",
    ),
    "next_steps": (
        "I will send your CV and call you on Friday.",
        "We will arrange the next interview and follow up next week.",
    ),
    # A business development call, and a contact update call.
    "needs": (
        "We need to hire two finance managers and an accounts executive.",
        "How many people do you need, at what level?",
    ),
    "how_they_hire": ("Our HR team posts job ads and we use other agencies.", "How do you hire today?"),
    "challenges": (
        "It is hard to find people with the right experience.",
        "These roles are difficult to fill.",
    ),
    "terms": (
        "Your fee is a number percent of the annual salary.",
        "The guarantee period and payment terms.",
    ),
    "decision": ("The CFO approves the agencies and signs off.", "Who makes the final decision on the hire?"),
    "timing": ("We need them on board before March.", "When do you need the role filled?"),
    "roles": ("The finance manager role is still open.", "That role was filled internally or put on hold."),
    "new_needs": ("We will open new roles next quarter.", "More headcount is coming."),
    "news": ("The company is expanding to a new office.", "There is a new CEO after the restructuring."),
    # A reference check.
    "referee": (
        "The referee is the finance director at the company.",
        "Her title, company and contact number.",
    ),
    "relationship": ("I managed her for three years.", "We worked together in the same team."),
    "role": ("She handled month-end closing and the audits.", "What were his responsibilities?"),
    "strengths": ("She is detail-oriented and reliable.", "His strength is leading the team."),
    "improve": ("He could improve his presentation skills.", "Her weakness is delegating work."),
    "reason_left": ("She left for a better opportunity.", "Why did he leave the company?"),
    "rehire": ("Would you hire her again?", "I would definitely rehire him."),
}
SAID["np"] = SAID["notice_period"]

# Words that say which of a screening call's own fields a sentence is about,
# where meaning alone mixes them up ("Expects around ⟨1⟩ a month" reads near
# a month's notice; "Currently drawing ⟨1⟩ basic" near an expected salary).
# A sentence with one of them is nudged towards that field (rough_sort.CUE);
# a salary's words count only in a sentence with a number in it. The Malay
# ones are said in English calls too.
CUES: dict[str, tuple[str, ...]] = {
    "current_salary": (
        "current salary",
        "drawing",
        "drawn",
        "earning",
        "earns",
        "earn",
        "basic",
        "paid",
        "gaji",
    ),
    "expected_salary": (
        "expect",
        "expects",
        "expecting",
        "expected",
        "expectation",
        "asking",
        "hoping",
        "hopes",
        "minta",
    ),
    "notice_period": ("notice", "notis"),
    "np": ("notice", "notis"),
}
# The fields whose words count only with a number said.
WITH_A_NUMBER = frozenset({"current_salary", "expected_salary"})
