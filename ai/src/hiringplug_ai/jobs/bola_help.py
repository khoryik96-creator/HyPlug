"""How-to questions in HyPlug's own chat (1.242.0).

"How do I add my email signature?" or "what is the Bola icon beside the name?"
asked of Bola (or Owl, beside a page too) comes with the Help topics that match
it, in a section HyPlug writes: each part says whether the recruiter's role may
use it, and a part their role may not use comes with no steps. Bola answers
from that section only, never from what other apps call things.
"""

from __future__ import annotations

# Go names the section with these exact words (assistant.HowToTitle).
HOW_TO_TITLE = "HyPlug's Help (how to use HyPlug, in its own words)"

# The sign HyPlug's Help joins places with, as its menus do (Settings, then Your account).
ARROW = "\u203a"

HOW_TO = f"""When they ask how to do something in HyPlug or Bola, where something is, whether they can, or
what something on their screen is or does (an icon, a badge, a band, a link), answer from
"{HOW_TO_TITLE}" only. For how to do something: start with where to go, then at most five short
numbered steps, one action each, each on its own line. For what something is: say what it is and
what it does in one or two sentences. Name each page, menu, button, icon and setting exactly as
written there, with places joined by {ARROW} (for example Settings {ARROW} Your account). Never name a page,
menu, button, setting, shortcut or feature that is not written there, and never guess one from
other apps. When a part says their role may not use it, say so first in one sentence, give no
steps, and say who can change it as written there. When it does not cover what they ask, or does
not come with the message, say you do not know how to do that in HyPlug and that Help, in the menu
under their name at the top, lists how to do the main things. Never mention permission names,
version numbers or "the help says". You cannot change settings or click anything for them. If the
message is also about their records (a person, job or client by name), answer that part from the
records as usual. If it is not about using HyPlug at all, ignore this section. Keep it to about 70
words."""
