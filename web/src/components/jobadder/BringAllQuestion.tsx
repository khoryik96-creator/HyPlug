// Asked once before Bring in everyone starts (1.261.0): how many, what it
// does with them, whose they will be, how long and how much room it takes,
// and what is wiser first. Every number is the server's, read when it opens.
// Cancel, Escape and closing the page start nothing.
import { useEffect, useRef } from "react";

import { ApiError } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { QuickAddDialog } from "../QuickAddDialog";
import { aboutTime, type BringPlan, checkFirst, count, noRoomText, num, roomText } from "./bringEveryone";
import { CV_CHECK_HREF } from "./cvCheck";

/** The most Bring in all matching takes at once (BringMany). */
const TRY = 200;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What it does, a line for each thing worth knowing. */
export function planLines(p: BringPlan): [string, string][] {
  const cvs = p.withResume === 0 ? "" : p.cvMinutes <= p.minutes ? " Their CVs are read along the way."
    : ` Reading all their CVs takes longer, ${aboutTime(p.cvMinutes)}: until then search finds people by name and details, not by the words in their CV.`;
  return [
    ["Duplicates", "Anyone already in HyPlug (same email or LinkedIn profile, or same phone and name) is joined to their candidate. The rest become new candidates, with their notes and CVs."],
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
  const noRoom = noRoomText(plan);
  const none = plan.people === 0;
  const saidAlready = !plan.enoughRoom && error instanceof ApiError && error.code === "JOBADDER_BRING_ALL_DISK_FULL";
  return (
    <QuickAddDialog title={plan.people === 1 ? "Bring in the 1 person left?" : `Bring in all ${num(plan.people)} people?`} onClose={onClose}>
      <div className="bring-all-question" ref={text} tabIndex={-1}>
        {none ? <p>No one is left: everyone in the archive is in HyPlug already.</p> : (
          <>
            {first && <p className="bring-all-warning"><b>Check their résumés first.</b> {first} <a href={CV_CHECK_HREF}>Open the Archive CV check</a></p>}
            {plan.importRunning && <p className="bring-all-warning"><b>JobAdder data is still being imported.</b> Wait until that is done, or some people may be left behind.</p>}
            {noRoom && <p className="bring-all-warning">{noRoom}</p>}
            <dl>{planLines(plan).map(([what, says]) => <div key={what}><dt>{what}</dt><dd>{says}</dd></div>)}</dl>
          </>
        )}
        {!saidAlready && <ErrorMessage error={error} />}
        <div className="row">
          {!none && (
            <button type="button" className="primary" disabled={pending || !plan.enoughRoom} onClick={onStart}>
              {pending ? "Starting…" : `Bring in ${count(plan.people, "person", "people")}`}
            </button>
          )}
          <button type="button" disabled={pending} onClick={onClose}>{none ? "Close" : "Cancel"}</button>
        </div>
      </div>
    </QuickAddDialog>
  );
}
