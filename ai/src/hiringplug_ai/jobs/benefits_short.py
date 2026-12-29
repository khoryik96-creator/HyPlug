"""A client's benefits put in short (company.read_benefits, 1.298.0): the
reading keeps every fact as the document words it (read_benefits.py), which is
sure but long; a handbook gives pages. So the items with long wording go to the
AI once more, to be written as short lines, "Name: amount, for whom", without
how to claim, definitions and legal wording.

Each line names the facts it comes from, and code checks it against them
(benefits_short_check.py): a figure that is not in them, or an amount, a
length of time or a benefit no line says any more, is asked for once more, and
what is still wrong or missing then comes back as it was read. An item that
gets no shorter, and all of them when the AI does not answer, stays as it was
read. Pure but for the call it is given: unit tested.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from .benefits_parts import parts
from .benefits_short_check import REMARKS, VALUE, Item, Lines, mended, unsure, written
from .benefits_short_prompt import prompt

LONG_FACT = 90  # characters: a line of the client's page
LONG_REMARKS = 160
MOST_AT_ONCE = 8000  # characters of items in one call, so that its answer is never cut off
_SMALL = re.compile(r"^[a-z](?=[a-z]*(?:[ ,:-]|$))")  # not of "iPhone" or "e.g."

Ask = Callable[[str], dict[str, Any] | None]


def _lines(text: str | None) -> list[str]:
    return parts(text or "")


def _item(name: str, id_: str, entry: dict[str, Any]) -> Item:
    """An item's facts, numbered over its value or its grades' values, then its remarks."""
    item = Item(id_, name, valued="value" in entry)
    item.add(VALUE, _lines(entry.get("value")))
    for g in entry.get("byGrade") or []:
        item.add(g["grade"], _lines(g["value"]), grade=True)
    item.add(REMARKS, _lines(entry.get("remarks")))
    return item


def items_of(found: dict[str, Any], labels: dict[str, str]) -> list[Item]:
    """The items filled in, the steps before an offer after the benefits; each knows what the others give."""
    entries = [*found["benefits"], *found["preOffer"]]
    items = [_item(labels.get(e["key"], e["key"]), f"b{n}", e) for n, e in enumerate(entries, 1)]
    for it in items:
        others = (" ; ".join([o.name, *(f.text for f in o.facts)]) for o in items if o is not it)
        it.elsewhere = " ; ".join(others)
    return items


def wordy(item: Item) -> bool:
    """Whether an item is not read at a glance as it is."""
    remarks = sum(len(f.text) for f in item.of(REMARKS))
    return remarks > LONG_REMARKS or any(len(f.text) > LONG_FACT for f in item.facts)


def _batches(items: list[Item]) -> list[list[Item]]:
    out: list[list[Item]] = []
    size = 0
    for item in items:
        length = len(item.shown())
        if not out or size + length > MOST_AT_ONCE:
            out.append([])
            size = 0
        out[-1].append(item)
        size += length
    return out


def _answers(batch: list[Item], ask: Ask) -> dict[str, Lines]:
    """What the AI wrote for each item, asked for once more where the check finds something."""
    by_id = {it.id: it for it in batch}
    out = written(ask(prompt([it.shown() for it in batch])), by_id)
    wrong = {id_: said for id_, it in by_id.items() if (said := unsure(it, out.get(id_)))}
    if wrong:
        again = [by_id[id_].shown() for id_ in wrong]
        second = written(ask(prompt(again, [s for said in wrong.values() for s in said])), by_id)
        for id_, lines in second.items():
            if id_ in wrong and len(unsure(by_id[id_], lines)) <= len(wrong[id_]):
                out[id_] = lines
    return out


def in_short(found: dict[str, Any], labels: dict[str, str], ask: Ask) -> dict[str, Any]:
    """The reading with its long items in short, a line for each fact in every item."""
    entries, items = [*found["benefits"], *found["preOffer"]], items_of(found, labels)
    short: dict[str, dict[str, list[str]]] = {}
    for batch in _batches([it for it in items if wordy(it)]):
        said = _answers(batch, ask)
        short |= {it.id: kept for it in batch if (kept := mended(it, said.get(it.id))) is not None}
    done = [_entry(e, short.get(it.id) or it.as_read()) for e, it in zip(entries, items, strict=True)]
    n = len(found["benefits"])
    return {**found, "benefits": done[:n], "preOffer": done[n:]}


def _under(lines: list[str]) -> str:
    """The lines one under the other, each starting with a capital letter."""
    return "\n".join(_SMALL.sub(lambda m: m.group(0).upper(), line) for line in lines)


def _entry(entry: dict[str, Any], lines: dict[str, list[str]]) -> dict[str, Any]:
    """An item with its lines in place."""
    out = dict(entry)
    for name in (VALUE, REMARKS):
        if name in out:
            out[name] = _under(lines.get(name, [])) or None
    if entry.get("byGrade"):
        out["byGrade"] = [{**g, "value": _under(lines[g["grade"]])} for g in entry["byGrade"]]
    return out
