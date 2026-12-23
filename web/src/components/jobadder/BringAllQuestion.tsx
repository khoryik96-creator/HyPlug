// Asked once before Bring in everyone starts (1.261.0): how many, what it
// does with them, whose they will be, how long and how much room it takes,
// and what is wiser first. Every number is the server's, read when it opens.
// Cancel, Escape and closing the page start nothing.
import { useEffect, useRef } from "react";

import { ApiError } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { QuickAddDialog } from "../QuickAddDialog";
import { aboutTime, type BringPlan, checkFirst, count, importText, noRoomText, num, roomText } from "./bringEveryone";
import { CV_CHECK_HREF } from "./cvCheck";

/** The most Bring in all matching takes at once (BringMany). */
const TRY = 200;
const IMPORT_HREF = "#/settings/jobadder-import";

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What it does, a line for each thing worth knowing. */
export function planLines(p: BringPlan): [string, string][] {
  const cvs = p.withResume === 0 ? "" : p.cvMinutes <= p.minutes ? " Their CVs are read along the way."
    : ` Reading all their CVs takes longer, ${aboutTime(p.cvMinutes)}: until then search finds people by name and details, not by the words in their CV.`;
  return [
    ["Duplicates", "Anyone already in HyPlug (same email, LinkedIn profile or phone, and the same name) is joined to their candidate. The rest become new candidates, with their notes and newest CVs; one with the email or phone of someone with another name is also put on Possible duplicates."],
    ["Deleted people", "Those in HyPlug's Bin are not brought in. Those deleted for good before this update may come back if JobAdder has them: HyPlug kept nothing to know them by."],
    ["Owner", `You (${p.ownerName}) will own all the new candidates, and HyPlug cannot change many owners at once. If another owner or admin should have them, let them press this button instead.`],
    ["Time", `${capital(aboutTime(p.minutes))}, in the background: everyone can keep working.${cvs}`],
    ["Cost", "None: no paid AI is used. Nobody is emailed."],
    ["Space", roomText(p)],
    ["Undo", `There is no undo for all of them at once.${p.people > TRY
      ? ` Try some first: press Cancel, then Bring in all matching (up to ${TRY}), and look at a few of them.` : ""}`],
  ];
}

export function BringAllQuestion({ plan, pending, error, onStart, onClose }: {
  plan: BringPlan; pending: boolean; error: unknown; onStart: () => void; onClose: () => void;
}) {
  // The keyboard starts at the text, not on a button: a second Enter must not start it.
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = text.current;
    node?.focus({ preventScroll: true });
    const dialog = node?.closest("dialog");
    if (dialog) dialog.scrollTop = 0; // on a phone it opened scrolled down to its first link
  }, []);
  const first = checkFirst(plan);
  const importing = importText(plan);
  const noRoom = noRoomText(plan);
  const none = plan.people === 0;
  const saidAlready = error instanceof ApiError
    && ((!plan.enoughRoom && error.code === "JOBADDER_BRING_ALL_DISK_FULL") || (plan.importRunning && error.code === "JOBADDER_TRANSFER_BUSY"));
  return (
    <QuickAddDialog title={plan.people === 1 ? "Bring in the 1 person left?" : `Bring in all ${num(plan.people)} people?`} onClose={onClose}>
      <div className="bring-all-question" ref={text} tabIndex={-1}>
        {none ? <p>No one is left: everyone in the archive is in HyPlug already.</p> : (
          <>
            {importing && <p className="bring-all-warning">{importing} <a href={IMPORT_HREF}>Open JobAdder import</a></p>}
            {first && <p className="bring-all-warning"><b>Check their résumés first.</b> {first} <a href={CV_CHECK_HREF}>Open the Archive CV check</a></p>}
            {noRoom && <p className="bring-all-warning">{noRoom}</p>}
            <dl>{planLines(plan).map(([what, says]) => <div key={what}><dt>{what}</dt><dd>{says}</dd></div>)}</dl>
          </>
        )}
        {!saidAlready && <ErrorMessage error={error} />}
        <div className="row">
          {!none && (
            <button type="button" className="primary" disabled={pending || !plan.enoughRoom || plan.importRunning} onClick={onStart}>
              {pending ? "Starting…" : `Bring in ${count(plan.people, "person", "people")}`}
            </button>
          )}
          <button type="button" disabled={pending} onClick={onClose}>{none ? "Close" : "Cancel"}</button>
        </div>
      </div>
    </QuickAddDialog>
  );
}
