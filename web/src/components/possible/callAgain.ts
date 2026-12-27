// People worth a call again for a job (1.278.0): the words on their row, and
// the address Today's row about them opens the job with
// (#/jobs/<id>?show=call-again).
import { useEffect } from "react";

import type { Schemas } from "../../api/client";
import { linkedinDates, timeAgo } from "../../labels";

const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "short", year: "numeric" });

/** Why, in a line: "At Northwind Trading since 2021 · last contact 2 years ago · CV from Mar 2023". */
export function callAgainWords(a: Schemas["CallAgain"], now = Date.now()): string {
  const since = a.since ? ` since ${linkedinDates(a.since)}` : "";
  const role = a.company ? `At ${a.company}${since}` : since && `In the same role${since}`;
  return [
    a.looking ? "Marked Looking out" : "",
    role,
    a.lastContactAt ? `last contact ${timeAgo(a.lastContactAt, now)}` : "no contact recorded",
    a.cvFrom ? `CV from ${monthYear(a.cvFrom)}` : "",
  ].filter(Boolean).join(" · ");
}

const ASKED = /^(#\/jobs\/jo_[0-9a-z]+)\?show=call-again$/;

/**
 * Tells when the page is opened (or, already open, asked again) to show the
 * people worth a call again. The address goes back to the job's own at once,
 * so everything else sees the job's page, and the same row can ask again.
 */
export function useCallAgainAsked(show: () => void) {
  useEffect(() => {
    const given = () => {
      const job = ASKED.exec(window.location.hash)?.[1];
      if (!job) return;
      window.history.replaceState(window.history.state, "", job);
      show();
    };
    given();
    window.addEventListener("hashchange", given);
    return () => { window.removeEventListener("hashchange", given); };
  }, [show]);
}
