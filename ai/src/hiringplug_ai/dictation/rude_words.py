"""Words that are never written on one reader's word alone (mixed_rude.py).
The text of a call goes into notes and into summaries clients may read, and a
reader that mishears an ordinary word ("annual", "public", a town) can write
one of these for it.

Only words that are vulgar, sexual or a slur whatever is spoken of, each as
it is written here. Left out on purpose: what a recruiter's call can mean
innocently, such as names (Dick, Hooker), "sex" on a form, "cum" in a job
title, "condom" (made here), "semen" (cement in Indonesian), "retardant",
"Negros" and "paki" in the Philippines, and mild words such as "crap", "damn"
and "hell"."""

from __future__ import annotations

_RUDE = """
anal anus arse arsehole ass asshole assholes bitch bitches blowjob boob boobs bullshit chink chinks cock
cocks cunt cunts fag faggot faggots fags fuck fucked fucker fuckers fucking fucks gook gooks horny incest
masturbate masturbating motherfucker nigga niggas nigger niggers orgasm orgasms penis penises porn porno
pubic pussies pussy rape raped rapes rapist rapists retard retarded retards sexy shit shits shitty slut
sluts tits vagina vaginas wank wanker wankers whore whores
"""

RUDE = frozenset(_RUDE.split())
