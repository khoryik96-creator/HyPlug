import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { CheckIcon } from "./ActionIcons";
import { CopyText } from "./CopyButton";
import { ErrorMessage } from "./ErrorMessage";
import { ApolloAlreadyIn, guessBasis, mayBeInHyPlug } from "./FindHRMatch";

type Connection = Schemas["ApolloConnection"];
type ConnectionAction = Schemas["ApolloConnectionAction"]["action"];
type Lookup = Schemas["ApolloLookup"];
type LookupAction = Schemas["ApolloLookupRequest"]["action"];

const connectionKey = ["hr-apollo-connection"] as const;

/** One person's lookup, shared by the dialog and their row (which shows it unlocking). */
export const lookupKey = (companyId: string, profileUrl: string) => ["hr-apollo-lookup", companyId, profileUrl] as const;
export async function postLookup(companyId: string, profileUrl: string, action: LookupAction, confirmation?: string, signal?: AbortSignal, replace?: string) {
  return unwrap(await api.POST("/v1/companies/{companyId}/hr-scan/apollo", {
    params: { path: { companyId } }, body: { profileUrl, action, confirmation, replace }, signal,
  }));
}
/** Sent to Apollo and not back yet. */
export const unlocking = (state: Lookup["state"] | undefined) => state === "queued" || state === "sending";
export function useHRApollo(enabled: boolean) {
  return useQuery({
    queryKey: connectionKey, enabled,
    queryFn: async ({ signal }) => unwrap(await api.GET("/v1/contacts/apollo", { signal })),
  });
}

function ApolloDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const previous = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    previous.current = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (previous.current instanceof HTMLElement) previous.current.focus();
    };
  }, []);
  return <dialog ref={dialog} className="panel hr-apollo-dialog" aria-labelledby="hr-apollo-title"
    onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <div className="row spread">
      <h3 id="hr-apollo-title">{title}</h3>
      <button type="button" className="link" onClick={onClose}>Close</button>
    </div>
    {children}
  </dialog>;
}

export function ApolloConnectionDialog({ connection, onClose }: { connection: ReturnType<typeof useHRApollo>; onClose: () => void }) {
  const cache = useQueryClient();
  const change = useMutation({
    mutationFn: async (action: ConnectionAction) => unwrap(await api.POST("/v1/contacts/apollo", { body: { action } })),
    onSuccess: (next) => { cache.setQueryData(connectionKey, next); },
  });
  const current: Connection | undefined = connection.data;
  const state = current?.state;
  return <ApolloDialog title="Apollo connection" onClose={onClose}>
    <ErrorMessage error={change.error ?? connection.error} />
    {connection.isPending && <p role="status">Checking connection…</p>}
    {state === "disabled" && <p>Ask your HyPlug administrator to configure the Apollo sign-in broker.</p>}
    {state === "connected" && <p>Connected as <strong>{current?.accountName}</strong>.</p>}
    {state === "expired" && <p>Your Apollo sign-in has expired. Disconnect it, then connect again.</p>}
    {state === "failed" && <p>Apollo didn’t finish sign-in. Cancel this attempt, then connect again.</p>}
    {state === "disconnected_locally" && <p>HyPlug stopped lookups. Retry disconnecting to end access at the broker.</p>}
    {state === "pending" && <p>Open Apollo to sign in, then return here to check your connection.</p>}
    <div className="row hr-apollo-actions">
      {state === "pending" && current?.authorizationUrl &&
        <a href={current.authorizationUrl} target="_blank" rel="noopener noreferrer">Open Apollo ↗</a>}
      {state === "pending" && <button type="button" className="primary" disabled={change.isPending}
        onClick={() => { change.mutate("poll"); }}>{change.isPending ? "Checking…" : "Check connection"}</button>}
      {(state === "connected" || state === "pending" || state === "expired" || state === "failed" || state === "disconnected_locally") && <button type="button" disabled={change.isPending} onClick={() => { change.mutate("disconnect"); }}>
        {state === "pending" || state === "failed" ? "Cancel sign-in" : state === "disconnected_locally" ? "Retry disconnect" : "Disconnect"}
      </button>}
      {state === "disconnected" &&
        <button type="button" className="primary" disabled={change.isPending} onClick={() => { change.mutate("start"); }}>
          {change.isPending ? "Starting…" : "Connect Apollo"}
        </button>}
    </div>
    {state === "disconnected_locally" && <p><button type="button" className="link" disabled={change.isPending}
      onClick={() => { change.mutate("forget"); }}>I revoked access in Apollo. Forget this connection.</button></p>}
  </ApolloDialog>;
}

const issues: Partial<Record<Lookup["state"], string>> = {
  ineligible: "Apollo lookup is available for people who may still work at this company.",
  rescan: "Run a new Find HR search to verify this company’s LinkedIn page before using Apollo.",
  disabled: "Ask your HyPlug administrator to configure Apollo.",
  disconnected: "Connect your own Apollo account first.",
  previous_connection: "This person already had a lookup on another connection. Check Apollo for the result and any credit use.",
  busy: "Another lookup is in progress on this Apollo connection.",
  mismatch: "Apollo couldn’t verify the LinkedIn profile and employer together.",
  pending: "Apollo is still processing this lookup. Check again for the result.",
  unconfirmed: "Apollo couldn’t confirm the result. A credit may have been used.",
  auth_required: "Apollo needs you to disconnect and reconnect. Check Apollo for any credit use on this lookup.",
  limited: "Apollo limited the lookup. Check your plan, credits, and account activity in Apollo.",
  cancelled: "The company, contact, or connection changed before the lookup. No Apollo request was sent.",
};

const absent: Record<NonNullable<Lookup["reason"]>, string> = {
  profile_not_found: "Apollo didn’t find this profile.",
  email_not_returned: "Apollo didn’t return a work email.",
  personal_email_only: "Apollo returned a personal address only.",
  email_redacted: "Apollo kept the email hidden.",
  email_unusable: "Apollo returned an unusable address.",
  contact_unconfirmed: "Apollo couldn’t confirm that the saved address belongs to this person at this company.",
  queue_expired: "The lookup expired in the queue.",
  retryable_limit: "The broker was busy before it could start this lookup.",
  reconnect_required: "Disconnect and reconnect Apollo to try again.",
  no_credits: "Apollo says your account has no credits left for lookups through apps. Check your credits in Apollo.",
  plan_not_allowed: "Apollo refused this lookup for your account: its plan may not allow email lookups through other apps, even when the Apollo LinkedIn extension works. Check your plan in Apollo.",
  rate_limited: "Apollo says too many lookups were made in a short time. Try again in a few minutes.",
};

const statusLabel: Record<NonNullable<Lookup["emailStatus"]>, string> = {
  verified: "Verified by Apollo", unverified: "Unverified", catch_all: "Catch-all domain", unavailable: "Unavailable",
  user_managed: "User-managed", unknown: "Verification unknown",
};

/** Seconds since `from`, ticking while `on`. */
function useSeconds(from: number | null, on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => { setNow(Date.now()); }, 1000);
    return () => { window.clearInterval(t); };
  }, [on]);
  return from === null ? null : Math.max(0, Math.round((now - from) / 1000));
}

/** Their likely email, free (colleagues' addresses): tried on a contact first, its mail server asked, before a credit is spent. */
function FreeGuess({ guess, onUse }: { guess: Schemas["EmailGuess"]; onUse?: () => Promise<void> }) {
  const use = useMutation({ mutationFn: async () => { await onUse?.(); } });
  return <div className="hr-apollo-box guess" role="note" aria-label="Free guess">
    <span><strong>Free guess from colleagues’ addresses</strong><br />
      <span className="hr-match-email"><CopyText text={guess.email} what="email" /></span><br />
      <span className="muted small">{guessBasis(guess)}. Not checked yet.</span>
      {onUse && <><br /><button type="button" className="hr-guess-use" disabled={use.isPending} onClick={() => { use.mutate(); }}>
        {use.isPending ? "Saving…" : "Add as contact with this email"}</button><br />
        <span className="muted small">Their mail server is asked whether it exists: no Apollo credit.</span></>}
      <ErrorMessage error={use.error} />
    </span>
  </div>;
}

export function ApolloLookupDialog({ companyId, companyName, person, onClose, openConnection, onUnlock, onUseGuess }: {
  companyId: string; companyName: string; person: Schemas["HrScanPerson"]; onClose: () => void; openConnection: () => void;
  /** Told when a lookup is sent (`sent`), or found still going when this opens, so the row shows it after this closes. */
  onUnlock?: (sent: boolean) => void;
  /** Saves their free guess on a contact (checked with the mail server) instead of a lookup. */
  onUseGuess?: () => Promise<void>;
}) {
  const cache = useQueryClient();
  const key = lookupKey(companyId, person.url);
  const send = (action: LookupAction, confirmation?: string, signal?: AbortSignal, replace?: string) =>
    postLookup(companyId, person.url, action, confirmation, signal, replace);
  const [polling, setPolling] = useState(true);
  const [confirmed, setConfirmed] = useState(0); // each confirmation is watched for its own 75 seconds
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const lookup = useQuery({
    queryKey: key, queryFn: ({ signal }) => send("preview", undefined, signal), gcTime: 0,
    refetchInterval: (query) => polling && unlocking(query.state.data?.state) ? 2500 : false,
  });
  useEffect(() => {
    const stop = window.setTimeout(() => { setPolling(false); }, 75_000);
    return () => { window.clearTimeout(stop); };
  }, [confirmed]);
  const change = useMutation({
    mutationFn: ({ action, confirmation, replace }: { action: LookupAction; confirmation?: string; replace?: string }) => send(action, confirmation, undefined, replace),
    onMutate: async () => { await cache.cancelQueries({ queryKey: key }); },
    onSuccess: (next, { action }) => {
      cache.setQueryData(key, next);
      if (action === "unlock") {
        setPolling(true);
        setConfirmed((n) => n + 1);
        setSentAt(Date.now());
        onUnlock?.(true);
      } else if (action === "save") {
        setSaved(next.state === "existing");
        // The address is on the contact now: the scan and contact lists show it.
        void cache.invalidateQueries({ queryKey: ["hr-scan", companyId] });
        void cache.invalidateQueries({ queryKey: ["contacts"] });
        void cache.invalidateQueries({ queryKey: ["contact"] });
      } else if ((next.state === "cancelled" || next.state === "ready") && !next.confirmation && next.reason !== "reconnect_required") {
        // A status check found the lookup never reached Apollo: preview again so it can be confirmed.
        void cache.invalidateQueries({ queryKey: key });
      }
    },
  });
  const result = lookup.data;
  const going = unlocking(result?.state);
  useEffect(() => { if (going) onUnlock?.(false); }, [going]); // eslint-disable-line react-hooks/exhaustive-deps -- once each time it is found going
  const sending = change.isPending && change.variables.action === "unlock";
  const inFlight = sending || unlocking(result?.state);
  const seconds = useSeconds(sentAt, inFlight);
  const askingCredit = (result?.state === "ready" || result?.state === "cancelled") && !!result.confirmation;
  return <ApolloDialog title="Work email" onClose={onClose}>
    <p className="hr-apollo-person"><strong>{person.name}</strong> · {companyName}</p>
    <ErrorMessage error={change.error ?? lookup.error} />
    {lookup.isPending && <p role="status">Checking HyPlug…</p>}
    {/* Someone in HyPlug may be them: shown before a credit is spent on an email HyPlug may have. */}
    {result && result.state !== "existing" && result.state !== "found" && mayBeInHyPlug(person) && person.match &&
      <ApolloAlreadyIn match={person.match} asking={askingCredit} />}
    {result && person.emailGuess && !inFlight && result.state !== "existing" && result.state !== "found" &&
      <FreeGuess guess={person.emailGuess} onUse={onUseGuess} />}
    {result && <div aria-live="polite">
      {inFlight && <div className="hr-apollo-box busy" role="status">
        <span className="hr-apollo-spinner" aria-hidden="true" />
        <span><strong>{result.state === "sending" ? "Apollo is looking up their work email…" : sending ? "Unlocking…" : "Queued for Apollo…"}</strong>
          {seconds !== null && <span className="muted"> {seconds}s</span>}
          <br /><span className="muted small">You can close this window: their row shows when it is done.</span></span>
      </div>}
      {result.email && result.state === "found" && <div className="hr-apollo-box done hr-apollo-address">
        <CheckIcon />
        <span><strong>Email unlocked</strong><br /><strong className="hr-apollo-email">{result.email}</strong><br />
          <span className="muted">{statusLabel[result.emailStatus ?? "unknown"]}</span></span>
      </div>}
      {result.email && result.state === "existing" && <div className={`hr-apollo-box${saved ? " done" : ""} hr-apollo-address`}>
        {saved && <CheckIcon />}
        <span>{saved && <><strong>Saved to their contact</strong><br /></>}<strong className="hr-apollo-email">{result.email}</strong><br />
          <span className="muted">{saved ? "Their row shows it now." : "Already in HyPlug. No Apollo credit used."}</span></span>
      </div>}
      {result.state === "found" && !result.contactEmail && <button type="button" className="primary" disabled={change.isPending}
        onClick={() => { change.mutate({ action: "save" }); }}>{change.isPending ? "Saving…" : "Save to contact"}</button>}
      {result.state === "found" && result.contactEmail && <>
        {/* Never overwrite an email without asking. */}
        <p>The contact already has <strong>{result.contactEmail}</strong>. Replace it with {result.email}?</p>
        <div className="row hr-apollo-actions">
          <button type="button" className="primary" disabled={change.isPending}
            onClick={() => { change.mutate({ action: "save", replace: result.contactEmail }); }}>{change.isPending ? "Replacing…" : "Replace"}</button>
          <button type="button" disabled={change.isPending} onClick={onClose}>Keep {result.contactEmail}</button>
        </div>
      </>}
      {issues[result.state] && <p>{(result.state === "cancelled" || result.state === "limited") && result.reason ? absent[result.reason] : issues[result.state]}</p>}
      {result.state === "not_found" && <p>{absent[result.reason ?? "email_not_returned"]} Check Apollo for any credit use.</p>}
      {askingCredit && !sending && <>
        <p>This lookup may use a credit from your Apollo account, even if no email is returned.</p>
        <button type="button" className="primary" disabled={change.isPending}
          onClick={() => { change.mutate({ action: "unlock", confirmation: result.confirmation }); }}>
          {person.match?.email || person.emailGuess ? "Unlock anyway (uses a credit)" : "Confirm credit use"}
        </button>
      </>}
      {(result.state === "unconfirmed" || result.state === "pending") && <button type="button" disabled={change.isPending}
        onClick={() => { change.mutate({ action: "check" }); }}>{change.isPending ? "Checking…" : "Check lookup status"}</button>}
      {(result.state === "disconnected" || result.state === "auth_required" ||
        (result.state === "cancelled" && result.reason === "reconnect_required" && !result.confirmation)) &&
        <button type="button" onClick={openConnection}>Open Apollo connection</button>}
      {(result.state === "busy" || ((result.state === "queued" || result.state === "sending") && !polling)) &&
        <button type="button" disabled={lookup.isFetching} onClick={() => { void lookup.refetch(); }}>Refresh status</button>}
    </div>}
  </ApolloDialog>;
}
