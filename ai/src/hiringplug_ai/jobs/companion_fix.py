"""companion.suggest_fix: a new way to find the LinkedIn companion's page locations when LinkedIn changed a
page (1.207.0; several pages, recipes and fixes without the AI 1.264.0).

The job holds private page samples of one read (elements, LinkedIn's own words, every other word as its
shape: nothing about a person; checked by the API before each was kept): the page it failed on, others it
failed on or was rescued on, and pages it worked on; and the places it may change with what each uses now.
Each sample is rebuilt as a page and read as the companion reads it. Places still found are left alone; when
none is gone, LinkedIn changed something a fix cannot follow and nothing is suggested. For the others:

1. candidates are made from where the place was read (companion_fix_seed): no AI, no tokens;
2. when none is sure, the AI is asked (companion_fix_prompt), once, and once more with why its candidates were
   refused;
3. each candidate is tried on every page and scored (companion_fix_score): one that finds the wrong kind of
   thing (the card around a name), or something else than was read on a page that worked, is dropped, and one
   a browser or the companion could not read never leaves here.

A place that chooses what the companion clicks is never asked about or proposed. Go (companion.fix_suggested)
checks the answer again and keeps it: for an owner or admin to apply, or to be tried by itself when it is
sure. The log says how many, never the sample.
"""

from __future__ import annotations

import json
import logging
from collections import Counter
from typing import TYPE_CHECKING, Any

from ..contracts import (
    CompanionFindRecipe,
    CompanionFixOutcome,
    CompanionFixSuggestedJob,
    CompanionSuggestFixJob,
    JobKind,
)
from ..providers import ProviderError
from ..queue import FollowUp
from . import companion_fix_kinds as kinds
from . import companion_fix_table as table
from .companion_fix_expect import NOTHING, Value
from .companion_fix_page import pages_of
from .companion_fix_prompt import MAX_TOKENS, SYSTEM, answer_of, candidates_of, prompt
from .companion_fix_score import Readings
from .companion_fix_scored import HIGH, Scored
from .companion_fix_seed import candidates

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py
ROUNDS = 2  # times the AI is asked, at most
AI_OFF = "the AI is switched off in the AI worker (HP_AI_PROVIDER is off)"


def plain(recipe: CompanionFindRecipe) -> dict[str, Any]:
    out: dict[str, Any] = recipe.model_dump(mode="json", by_alias=True, exclude_none=True)
    return out


def values_of(payload: CompanionSuggestFixJob) -> dict[str, list[Value]]:
    """What each place a fix may change uses now: its recipes first, then its selectors, then the companion's
    own recipes (which it tries after those of a fix in use)."""
    out: dict[str, list[Value]] = {}
    for r in payload.recipePlaces or ():
        out[r.key] = [{"recipes": [plain(x) for x in r.recipes]}]
    for p in payload.places:
        out.setdefault(p.key, []).append({"selectors": [s.root for s in p.selectors]})
    for key, values in out.items():
        used = [r for v in values for r in v.get("recipes", ())]
        if own := [r for r in table.RECIPES.get(key, ()) if r not in used]:
            values.append({"recipes": own})
    return {key: values for key, values in out.items() if not table.pinned(key)}


def _around(key: str) -> list[str]:
    """The places a place is found in, one around the other."""
    scope = table.place(key).get("scope")
    return [scope, *_around(scope)] if scope else []


class Fixing:
    """One fix being made: the pages, the candidates tried for each place, and those to propose."""

    def __init__(self, payload: CompanionSuggestFixJob) -> None:
        self.read = payload.read
        self.pages = pages_of(payload)
        current = values_of(payload)
        # What holds others first (a panel, a card), so a name is looked for in it as it is found now.
        self.order = sorted(
            current, key=lambda key: (len(_around(key)), kinds.kind_of(key) != "card", key in kinds.PARENTS)
        )
        self.readings = Readings(self.pages, current)
        self.gone = [key for key in self.order if self.readings.broken(key)]
        self.tried: dict[str, list[Scored]] = {}
        self.proposals: dict[str, dict[str, Any]] = {}
        self.tokens = [0, 0]
        self.model: str | None = None

    def missing(self) -> list[str]:
        return [k for k in self.order if k not in self.proposals and self.readings.broken(k)]

    def propose(self, key: str, best: Scored) -> None:
        now = self.readings.now(self.pages[0], key)
        mine = best.value
        self.proposals[key] = {
            "key": key,
            "selectors": mine.get("selectors", []),
            "recipes": mine.get("recipes"),
            "confidence": best.confidence,
            "source": best.source,
            "results": best.results,
            "foundBefore": now.count if now.right else 0,
            "foundAfter": best.found,
        }
        self.readings.take(key, mine)
        for inside in [k for k in self.tried if key in _around(k)]:
            del self.tried[inside]  # they are looked for in it as it is found now

    def from_pages(self, *, sure_only: bool) -> None:
        """The places the pages alone show how to find; sure_only leaves the others for the AI."""
        for key in self.missing():
            cards = {p.id: self.readings.cards(p, key) for p in self.pages}
            if key not in self.tried:
                seeds = candidates(self.pages, key, cards)
                self.tried[key] = [self.readings.score(key, c, "seed") for c in seeds]
            best = self.readings.best(self.tried[key])
            if best and (best.confidence == HIGH or not sure_only):
                self.propose(key, best)

    def ask(self, ai: Any) -> None:
        """Asks the AI for the places still missing, and once more for those whose candidates were refused."""
        asked = set[str]()
        refused: dict[str, list[str]] = {}
        for _ in range(ROUNDS):
            missing = [k for k in self.missing() if k not in asked or k in refused]
            if not missing:
                return
            working = [
                k for k in self.order if k not in missing and self.readings.works(self.pages[0], k) is True
            ]
            current = self.readings.current
            question = prompt(self.read, missing, current, self.pages, working=working, refused=refused)
            done = ai.complete(SYSTEM, question, max_tokens=MAX_TOKENS)
            self.model = done.model
            self.tokens[0] += done.input_tokens
            self.tokens[1] += done.output_tokens
            fixes = answer_of(done.text)
            asked.update(missing)
            refused = {}
            for key in missing:
                mine = [self.readings.score(key, c, "ai") for c in candidates_of(key, fixes.get(key))]
                self.tried.setdefault(key, []).extend(mine)
                best = self.readings.best(self.tried[key])
                if best:
                    self.propose(key, best)
                elif mine:
                    refused[key] = [f"{json.dumps(c.new)}: {c.why()}" for c in mine]

    def check(self) -> str | None:
        """What was most often wrong with the candidates."""
        wrong = sum((c.problems for tried in self.tried.values() for c in tried), Counter[str]())
        told = [why for why, _ in wrong.most_common() if why != NOTHING]
        return told[0] if told else (NOTHING if wrong else None)


def run(payload: CompanionSuggestFixJob, deps: Deps) -> list[FollowUp]:
    fixing = Fixing(payload)
    use_ai = payload.useAi is not False
    error = None
    if fixing.gone:
        fixing.from_pages(sure_only=use_ai)
        if use_ai and fixing.missing():
            try:
                ai = deps.provider(payload.ai)
                if ai is None:
                    error = AI_OFF
                else:
                    fixing.ask(ai)
            except ProviderError as exc:
                error = str(exc)
            except (ValueError, TypeError):  # JSONDecodeError is a ValueError
                error = "its answer could not be read"
            fixing.from_pages(sure_only=False)  # what the pages alone show is kept, whatever the AI said
    proposals = list(fixing.proposals.values())
    if proposals:
        outcome, error = CompanionFixOutcome.proposed, None
    elif error:
        outcome = CompanionFixOutcome.failed
    else:
        outcome = CompanionFixOutcome.no_safe_fix if fixing.gone else CompanionFixOutcome.nothing_missing
    log.info(
        "companion fix suggested",
        extra={
            "fix_id": payload.fixId.root,
            "pages": len(fixing.pages),
            "missing": len(fixing.gone),
            "proposed": len(proposals),
            "from_pages": sum(p["source"] == "seed" for p in proposals),
            "ok": error is None,
        },
    )
    answer = {
        "fixId": payload.fixId,
        "outcome": outcome,
        "proposals": proposals,
        "error": (error or "")[:500] or None,
        "check": fixing.check() if outcome == CompanionFixOutcome.no_safe_fix else None,
        "model": fixing.model,
        "inputTokens": fixing.tokens[0],
        "outputTokens": fixing.tokens[1],
    }
    return [
        FollowUp(
            queue=RESULT_QUEUE,
            kind=JobKind.companion_fix_suggested,
            payload=CompanionFixSuggestedJob.model_validate(answer),
        )
    ]
