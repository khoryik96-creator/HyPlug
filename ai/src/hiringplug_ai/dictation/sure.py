"""Whether what the fast reader (parakeet.py) wrote is to be trusted, or
Whisper had better read it again."""

from __future__ import annotations

from .engine import garbled
from .malay_words import chinese

# Unsure of what it heard: how likely it held its own words (the mean of their
# log probabilities) in a second of speech or more, or hardly a word in four.
# Measured: these pick out what is not English, music, and far voices, about 1
# in 20 pieces of clear English.
LEAST_LIKELY = -0.25
JUDGED_FROM_SECONDS = 1.0
FEW_WORDS_FROM_SECONDS = 4.0
FEWEST_WORDS_A_SECOND = 0.5
CHARACTERS_A_WORD = 1.6  # Chinese ones, to a word of them


def sure_of(text: str, logprobs: list[float], seconds: float) -> bool:
    """Whether what it wrote for that much speech is to be trusted."""
    if seconds >= JUDGED_FROM_SECONDS and (not logprobs or sum(logprobs) / len(logprobs) < LEAST_LIKELY):
        return False
    return enough(text, seconds) and not garbled(text)


def enough(text: str, seconds: float) -> bool:
    """Whether that is as much as is said in so many seconds of speech: any
    word, or in a longer one a word in two seconds."""
    words = words_in(text)
    if seconds >= FEW_WORDS_FROM_SECONDS:
        return words / seconds >= FEWEST_WORDS_A_SECOND
    return words > 0 or seconds < JUDGED_FROM_SECONDS


def words_in(text: str) -> float:
    """How many words that is, marks by themselves being none."""
    characters = sum(map(chinese, text))
    others = "".join(" " if chinese(c) else c for c in text).split()
    return sum(any(map(str.isalnum, w)) for w in others) + characters / CHARACTERS_A_WORD
