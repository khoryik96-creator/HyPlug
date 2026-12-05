// Find HR › a person's work email button, as their Apollo lookup goes: amber
// when someone in HyPlug may be them already (look first), turning while it is
// unlocked, green once the email is back (open it to save) or saved.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { Schemas } from "../api/client";
import { MailCheckIcon, MailIcon } from "./ActionIcons";
import { lookupKey, postLookup, unlocking } from "./FindHRApollo";
import { mayBeInHyPlug } from "./FindHRMatch";

type Person = Schemas["HrScanPerson"];

/** How long a row keeps checking on a lookup sent from it. */
const WATCH_MS = 3 * 60_000;

export function ApolloEmailAction({ companyId, person, sentAt, onOpen }: {
  companyId: string; person: Person; sentAt: number | undefined; onOpen: () => void;
}) {
  return sentAt === undefined ? <EmailButton person={person} onOpen={onOpen} />
    : <SentLookup companyId={companyId} person={person} sentAt={sentAt} onOpen={onOpen} />;
}

function EmailButton({ person, onOpen, state }: { person: Person; onOpen: () => void; state?: "busy" | "found" }) {
  const maybe = !state && mayBeInHyPlug(person);
  const tip = state === "busy" ? "Unlocking their work email…" : state === "found" ? "Work email unlocked: open to save it"
    : maybe ? "May be in HyPlug already: look before unlocking" : "Find their work email";
  return (
    <button type="button" className={`icon-action icon-outline hr-email-action${state ? ` ${state}` : maybe ? " maybe" : ""}`}
      aria-label={`Work email for ${person.name}`} aria-description={tip} aria-busy={state === "busy" || undefined} data-tip={tip}
      onClick={(e) => { e.stopPropagation(); onOpen(); }}>
      {state === "busy" ? <span className="hr-apollo-spinner" aria-hidden="true" /> : state === "found" ? <MailCheckIcon /> : <MailIcon />}
    </button>
  );
}

/** A lookup sent from this row: watched until Apollo answers (the dialog may be closed meanwhile). */
function SentLookup({ companyId, person, sentAt, onOpen }: { companyId: string; person: Person; sentAt: number; onOpen: () => void }) {
  const lookup = useQuery({
    queryKey: lookupKey(companyId, person.url),
    queryFn: ({ signal }) => postLookup(companyId, person.url, "preview", undefined, signal),
    refetchInterval: (q) => unlocking(q.state.data?.state) && Date.now() - sentAt < WATCH_MS ? 3000 : false,
  });
  // Watched for a while only: then (or when it cannot be checked) the row stops turning; the window checks again.
  // The send whose watch ran out: one sent again (a new sentAt) is watched afresh.
  const [ranOut, setRanOut] = useState<number | null>(() => (Date.now() - sentAt < WATCH_MS ? null : sentAt));
  useEffect(() => {
    const t = window.setTimeout(() => { setRanOut(sentAt); }, Math.max(0, sentAt + WATCH_MS - Date.now()));
    return () => { window.clearTimeout(t); };
  }, [sentAt]);
  const watching = ranOut !== sentAt;
  const state = lookup.data?.state;
  const going = watching && !lookup.isError && (unlocking(state) || (state === undefined && lookup.isPending));
  if (state === "existing") {
    return <span className="hr-apollo-saved" role="img" aria-label={`Work email unlocked and saved for ${person.name}`}
      data-tip="Unlocked with Apollo and saved"><MailCheckIcon /></span>;
  }
  return <EmailButton person={person} onOpen={onOpen}
    state={going ? "busy" : state === "found" ? "found" : undefined} />;
}
