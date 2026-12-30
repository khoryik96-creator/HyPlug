import { type ReactNode, useState } from "react";

import type { Application, Permission, Schemas } from "../api/client";
import { closedWhy } from "../labels";
import { IconButton, MailIcon } from "./ActionIcons";
import { MoveMenu, timeInStage } from "./ApplicationCard";
import { ApplicationPlacement, usePlacementOnce } from "./ApplicationPlacement";
import { ApplicationFit } from "./Fit";
import { ApplicationInterviews } from "./Interviews";
import { ApplicationOffers, useApplicationOffers } from "./Offers";
import { type Column, stageLabel } from "./stages/columns";
import type { MoveRequest } from "./useMoveApplication";
import { NO_NUMBER_TIP, WhatsAppIcon } from "./WhatsApp";

/**
 * One job a candidate is on. All its lone buttons stand in the first row, in the order of the places
 * there, whichever part loads first; under it only what a part has to tell, its forms and its errors.
 */
export function CandidateJobCard({ app: a, columns, cats, candidateName, hasNumber = false, canUpdate, permissions, moving, onMove, onEmail, onWhatsApp, children }: {
  app: Application; columns?: Column[]; cats?: Schemas["StageCategory"][]; candidateName?: string; canUpdate: boolean; permissions: Permission[];
  /** A phone number is saved for them. */
  hasNumber?: boolean;
  moving: boolean; onMove: (m: MoveRequest) => void; onEmail: () => void; onWhatsApp: () => void;
  /** What a move asks first, right under the first row. */
  children?: ReactNode;
}) {
  const [fitAt, setFitAt] = useState<HTMLElement | null>(null);
  const [scoreAt, setScoreAt] = useState<HTMLElement | null>(null);
  const [offerAt, setOfferAt] = useState<HTMLElement | null>(null);
  const [scheduleAt, setScheduleAt] = useState<HTMLElement | null>(null);
  const [rowEnd, setRowEnd] = useState<HTMLElement | null>(null);
  const [offerEnd, setOfferEnd] = useState<HTMLElement | null>(null);
  // Record placement ends the offer's line; with no offer, the first row (once that is known, so it never moves).
  const offers = useApplicationOffers(a.id, a.stage, permissions.includes("offers:read"));
  const recordAt = offers.current ? offerEnd : offers.loading ? null : rowEnd;
  // At Offer and Placed the first row's buttons depend on both: it is shown once they are read, not moved under the pointer. Once shown it stays.
  const ending = a.stage === "offer" || a.stage === "placed";
  const placements = usePlacementOnce(a.id, ending && permissions.includes("placements:read"));
  const [settled, setSettled] = useState(false);
  if (!settled && !(ending && (offers.loading || (!offers.current && placements.isLoading)))) setSettled(true);
  return (
    <li className="app-card">
      <div className={settled ? "app-card-head" : "app-card-head settling"}>
        <div className="app-card-title">
          <a href={`#/jobs/${a.jobId}`}>{a.jobTitle}</a>
          <span className="muted small">{a.companyName}</span>
        </div>
        <div className="part-place" ref={setFitAt} />
        <div className="app-card-stage">
          <span className={`badge ${a.stage}`}>{stageLabel(a, columns, cats)}</span>
          <span className="muted small">{closedWhy(a) || `${timeInStage(a)} in this stage`}</span>
        </div>
        <div className="app-card-actions">
          {canUpdate && <MoveMenu app={a} busy={moving} onMove={onMove} columns={columns} />}
          {permissions.includes("emails:send") && <IconButton label="Email client" icon={<MailIcon />} onClick={onEmail} />}
          {permissions.includes("emails:send") && permissions.includes("notes:create") && (
            <IconButton label="WhatsApp about this job" tip={hasNumber ? `WhatsApp ${a.candidateName} about this job, without naming the client` : NO_NUMBER_TIP}
              icon={<WhatsAppIcon />} className="icon-whatsapp" disabled={!hasNumber} onClick={onWhatsApp} />
          )}
          <div className="part-place" ref={setScoreAt} />
          <div className="part-place" ref={setOfferAt} />
          <div className="part-place" ref={setScheduleAt} />
          <div className="part-place" ref={setRowEnd} />
        </div>
      </div>
      {children}
      <div className="app-card-body">
        {permissions.includes("matching:read") && <ApplicationFit applicationId={a.id} permissions={permissions} badgeAt={fitAt} buttonAt={scoreAt} />}
        {permissions.includes("offers:read") && <ApplicationOffers applicationId={a.id} stage={a.stage} permissions={permissions} buttonAt={offerAt} endRef={setOfferEnd} />}
        {permissions.includes("placements:read") && <ApplicationPlacement applicationId={a.id} stage={a.stage} permissions={permissions} buttonAt={recordAt} />}
        {permissions.includes("interviews:read") && (
          <ApplicationInterviews applicationId={a.id} candidateId={a.candidateId} candidateName={candidateName} closed={["rejected", "withdrawn", "placed"].includes(a.stage)} permissions={permissions} buttonAt={scheduleAt} />
        )}
      </div>
    </li>
  );
}
