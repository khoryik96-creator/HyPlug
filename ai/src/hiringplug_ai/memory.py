"""What a process does with memory it is done with (the C library's own
settings, mallopt(3)).

A reader of recorded calls (call_reader.py) needs up to 400 MB for a piece of a
call, in thousands of blocks. As a rule most of that goes back to the system
as soon as it is free and is got from it anew, page by page, for the next
block: with a piece of 28 seconds 240,000 times, an eighth of the time it
takes. So a reader keeps a part of it while calls come in, enough for nearly
all of that, and gives it back when none has come for a while."""

from __future__ import annotations

import contextlib
import ctypes

# malloc.h: how much free memory the heap may end with before that is given
# back; from which size on a block is got from the system by itself, and given
# back as it is freed (the largest it takes); how many heaps the threads of a
# process have, each of which would keep as much.
M_TRIM_THRESHOLD, M_MMAP_THRESHOLD, M_ARENA_MAX = -1, -3, -8
MB = 1024 * 1024
KEEPS = {M_TRIM_THRESHOLD: 256 * MB, M_MMAP_THRESHOLD: 32 * MB, M_ARENA_MAX: 1}


def keep() -> None:
    """From here on this process keeps some of what it is done with, for the next time."""
    with contextlib.suppress(AttributeError):  # another C library than Linux servers have: as it is
        for what, value in KEEPS.items():
            ctypes.CDLL(None).mallopt(what, value)


def give_back() -> None:
    """What it kept goes back to the system."""
    with contextlib.suppress(AttributeError):
        ctypes.CDLL(None).malloc_trim(0)
