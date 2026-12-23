"""cv.find_contacts: which of some formatted CVs made earlier show how to reach
the candidate (cv.contacts_found, back to Go, which lists them and has those it
can laid out again). No AI is asked: the rules are those that keep it out of
new CVs (cvstudio_contacts), so what is found here is what laying one out again
takes out. Only the kind of detail is sent back; nothing of a CV is logged."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from .. import cvstudio_contacts as contacts
from .. import cvstudio_shape as shape
from ..contracts import CvContactsFoundJob, CvFindContactsJob, JobKind
from ..cvstudio_phone import phone_sure
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py


def run(payload: CvFindContactsJob, deps: Deps) -> list[FollowUp]:  # no AI, no download: deps unused
    found = []
    for one in payload.cvs:
        who = one.reach.model_dump()
        if one.cv is not None:
            shows = contacts.shown_by(phone_sure(shape.flat_groups(one.cv), who), who)
        else:
            shows = contacts.shown_in(one.text or "", who)
        found.append({"documentId": one.documentId, "shows": shows})
    log.info(
        "formatted cvs looked through for contact details",
        extra={"looked_at": len(found), "show_some": sum(bool(f["shows"]) for f in found)},
    )
    result = CvContactsFoundJob.model_validate({"after": payload.after, "last": payload.last, "cvs": found})
    return [FollowUp(queue=RESULT_QUEUE, kind=JobKind.cv_contacts_found, payload=result)]
