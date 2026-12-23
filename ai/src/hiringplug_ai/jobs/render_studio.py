"""cv.render_studio: lay a CV edited on the page out again with CV Studio's
renderer and template (no AI is asked), and send the Word file back to Go
(cv.studio_rendered), which saves it in place of the formatted CV it was made
from. Contact details are taken out of every CV, and a blind CV is swept for
the candidate's identity too, as when it was made. Anything that fails is sent
back as the reason, never raised, so the person waiting sees why. What the CV
says is never logged."""

from __future__ import annotations

import base64
import logging
from typing import TYPE_CHECKING

from .. import cvstudio, cvstudio_edit
from ..contracts import CvRenderStudioJob, CvStudioRenderedJob, JobKind, StudioCvIdentity
from ..cvstudio_phone import phone_sure
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py


def run(payload: CvRenderStudioJob, deps: Deps) -> list[FollowUp]:  # no AI, no download: deps unused
    result = CvStudioRenderedJob(
        studioCvId=payload.studioCvId,
        version=payload.version,
        savedAt=payload.savedAt,
        docxBase64=None,
        error=None,
    )
    problem = cvstudio_edit.problem(payload.cv)
    if problem is not None:
        result.error = problem[:2000]
    else:
        who = _identity(payload.identity)
        reach = _identity(payload.reach) or who
        earlier = bool(payload.earlier)
        cv = phone_sure(payload.cv, reach) if payload.reach else payload.cv
        try:
            docx = cvstudio.render(
                cv,
                alignment=payload.alignment.value,
                bullet_levels=[level.model_dump() for level in payload.bulletLevels],
                identity=reach,
                earlier=earlier,
            )
        except Exception:
            log.exception("cv studio renderer failed")
            result.error = "the Word file could not be made"
        else:
            left = cvstudio.identity_left(docx, who) if who else []
            reached = cvstudio.contacts_left(docx, cv, identity=reach, earlier=earlier)
            if reached:
                shown = " and ".join(reached)
                result.error = f"this CV would show the candidate's {shown}: take it out and save again"
            elif left:
                shown = " and ".join(left)
                result.error = f"this blind CV would show the candidate's {shown}: take it out and save again"
            else:
                result.docxBase64 = base64.b64encode(docx).decode("ascii")
                clean = cvstudio.without_contacts(cv, identity=reach, earlier=earlier)
                if clean != cv:  # none sent back: nothing was taken out
                    result.cv = clean  # what the file says, for HyPlug to keep in the edit's place
    log.info(
        "studio cv laid out", extra={"studio_cv_id": payload.studioCvId.root, "ok": result.error is None}
    )
    return [FollowUp(queue=RESULT_QUEUE, kind=JobKind.cv_studio_rendered, payload=result)]


def _identity(who: StudioCvIdentity | None) -> dict[str, str]:
    """Who the candidate is, for the sweeps to look for; empty when not sent."""
    said = who.model_dump().items() if who else ()
    return {k: v.strip() for k, v in said if isinstance(v, str) and v.strip()}
