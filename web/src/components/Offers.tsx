import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type Ref, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { applicationOffersKey, offersKey } from "../api/keys";
import { OFFER_STATUS, PAY_PERIOD, formatDay, formatMoney, keysOf } from "../labels";
import { CheckIcon, CloseIcon, EditIcon, FlagIcon, IconButton, OfferIcon, UndoIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { CURRENCIES, fieldErrors } from "./forms";
import { IconPlace, InPlace, Opened, type Place } from "./Place";
import { SaveError } from "./SaveError";

type Offer = Schemas["Offer"];
type Step = Schemas["OfferStep"];

/** What a change of its terms takes away. */
const UNDONE: Partial<Record<Offer["status"], string>> = { pending_approval: "waiting for approval", approved: "approved", sent: "marked as sent" };
const open = (o: Offer) => o.status !== "declined" && o.status !== "withdrawn";

/** An application's offers, and the open one: for its line here, and for the card, which puts Record placement at its end. */
export function useApplicationOffers(applicationId: string, stage: string, allowed = true) {
  const enabled = allowed && ["submitted", "interview", "offer", "placed"].includes(stage);
  const list = useQuery({
    queryKey: applicationOffersKey(applicationId),
    // Shows the salary offered: asked for, and counted as shown (so not read again when the window gets focus).
    queryFn: async () => unwrap(await api.GET("/v1/offers", { params: { query: { applicationId, includeSalary: true } } })).items,
    refetchOnWindowFocus: false,
    enabled,
  });
  return { enabled, list, loading: enabled && list.isPending, current: enabled ? list.data?.find(open) : undefined };
}

/** An application's offers (the open one first), or making one. buttonAt, endRef: the card's places for Make offer and for what ends the offer's line. */
export function ApplicationOffers({ applicationId, stage, permissions, buttonAt, endRef }: {
  applicationId: string; stage: string; permissions: Permission[]; buttonAt?: Place; endRef?: Ref<HTMLDivElement>;
}) {
  const [making, setMaking] = useState(false);
  const { enabled, list, loading, current } = useApplicationOffers(applicationId, stage);
  if (!enabled) return null;
  // While it loads its place is kept, but not at Offer, where there is nearly always one already.
  const canMake = !current && stage !== "placed" && permissions.includes("offers:manage") && (list.isSuccess || (loading && stage !== "offer"));
  return (
    <>
      {canMake && (
        <InPlace at={buttonAt}>
          {making || loading ? <IconPlace /> : <IconButton label="Make offer" icon={<OfferIcon />} onClick={() => { setMaking(true); }} />}
        </InPlace>
      )}
      {(list.error ?? current ?? making) && (
        <div className="offers">
          <ErrorMessage error={list.error} />
          {current && <OfferItem offer={current} permissions={permissions} endRef={endRef} />}
          {making && <Opened><OfferForm applicationId={applicationId} permissions={permissions} onDone={() => { setMaking(false); }} /></Opened>}
        </div>
      )}
    </>
  );
}

function salaryText(o: Offer): string | null {
  if (!o.salary) return null;
  return `${formatMoney(o.salary.amount, o.salary.currency)} a ${PAY_PERIOD[o.salary.period].toLowerCase()}`;
}

/**
 * One offer: the agency's own record of the figure (HyPlug sends it to
 * nobody), its approval, and what the user may do. "Sent", with its answer,
 * is only on those marked so before 1.261.7, or by an outside program.
 */
export function OfferItem({ offer: o, permissions, showCandidate = false, endRef }: {
  offer: Offer; permissions: Permission[]; showCandidate?: boolean;
  /** A place at the end of its line, after its buttons. */
  endRef?: Ref<HTMLDivElement>;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: offersKey });
    await queryClient.invalidateQueries({ queryKey: ["applications"] });
  };
  const step = useMutation({
    mutationFn: async (s: Step) =>
      unwrap(await api.POST("/v1/offers/{offerId}/steps", { params: { path: { offerId: o.id } }, body: { version: o.version, step: s } })),
    onSettled: refresh,
  });
  const decide = useMutation({
    mutationFn: async (approve: boolean) => unwrap(await api.POST("/v1/offers/{offerId}/decision", {
      params: { path: { offerId: o.id } }, body: { version: o.version, approve, ...(note.trim() ? { note: note.trim() } : {}) },
    })),
    onSettled: refresh,
  });
  const manage = permissions.includes("offers:manage");
  const approver = permissions.includes("offers:approve");
  const button = (label: string, icon: ReactNode, onClick: () => void, className = "doc-btn") => (
    <button type="button" className={className} disabled={step.isPending || decide.isPending} onClick={onClick}>{icon} {label}</button>
  );
  const salary = salaryText(o);
  const facts = [
    salary ?? (o.restrictedFields.includes("salary") ? null : "no salary yet"),
    o.startDate && `starts ${formatDay(o.startDate)}`,
    o.expiresOn && `answer by ${formatDay(o.expiresOn)}`,
  ].filter(Boolean);
  const last = facts.pop();
  // One line: the figure, its status, its buttons, then what else there is to say. Where it does not fit, its
  // last words go to the next line with the buttons, so no button stands away from the text.
  return (
    <article className="offer" aria-label={`Offer to ${o.candidateName}`}>
      <strong>Offer</strong>{showCandidate && <> to <a href={`#/candidates/${o.candidateId}`}>{o.candidateName}</a> for {o.jobTitle}</>}{" "}
      {facts.map((f) => <span key={f} className="muted"><span className="nowrap">{f}</span> · </span>)}
      <div className="offer-end">
        {(last ?? o.status !== "draft") && (
          <div>
            {last && <span className="muted nowrap">{last}</span>}
            {o.status !== "draft" && <>{" "}<span className={`badge ${o.status}`}>{OFFER_STATUS[o.status]}</span></>}
          </div>
        )}
        <div className="offer-buttons">
          {editing ? <IconPlace /> : (
            <>
              {manage && ["draft", "pending_approval", "approved", "sent"].includes(o.status) && (
                <IconButton label="Edit offer" icon={<EditIcon />} className="icon-outline" disabled={step.isPending || decide.isPending} onClick={() => { setEditing(true); }} />
              )}
              {manage && o.status === "draft" && !approver && button("Ask for approval", <FlagIcon />, () => { step.mutate("request_approval"); })}
              {manage && o.status === "sent" && (
                <>
                  {button("Accepted", <CheckIcon />, () => { step.mutate("accept"); }, "doc-btn good")}
                  {button("Declined", <CloseIcon />, () => { step.mutate("decline"); })}
                </>
              )}
            </>
          )}
          {endRef && <div className="part-place" ref={endRef} />}
        </div>
      </div>
      {!editing && (
        <>
          {o.terms && <p className="muted small">{o.terms}</p>}
          {o.status === "pending_approval" && o.requestedByName && <p className="muted small">Approval asked by {o.requestedByName}.</p>}
          {o.decidedByName && o.status !== "pending_approval" && (
            <p className="muted small">
              {o.status === "draft" ? "Sent back" : "Approved"} by {o.decidedByName}{o.decisionNote && <>: {o.decisionNote}</>}
            </p>
          )}
          {o.status === "accepted" && <p className="small">Accepted. Record the placement when the start is confirmed.</p>}
        </>
      )}
      {editing ? <Opened><OfferForm applicationId={o.applicationId} offer={o} permissions={permissions} onDone={() => { setEditing(false); }} /></Opened> : (
        <>
          {approver && o.status === "pending_approval" && o.requestedBy !== me.data?.user.id && (
            <div className="offer-decision" role="group" aria-label="Your decision">
              <input aria-label="Note" placeholder="Note" value={note} onChange={(e) => { setNote(e.target.value); }} />
              <button type="button" disabled={decide.isPending} onClick={() => { decide.mutate(true); }}>Approve</button>
              <button type="button" className="doc-btn" disabled={decide.isPending} onClick={() => { decide.mutate(false); }}><UndoIcon /> Send back</button>
            </div>
          )}
          <ErrorMessage error={step.error ?? decide.error} />
        </>
      )}
    </article>
  );
}

/** Make an offer (the application moves to offer), or change or remove one. onCancel: leaving without saving (default: onDone). */
export function OfferForm({ applicationId, offer, permissions, onDone, onCancel }: { applicationId: string; offer?: Offer; permissions: Permission[]; onDone: () => void; onCancel?: () => void }) {
  const queryClient = useQueryClient();
  const withSalary = permissions.includes("offers.salary:update");
  const [opened] = useState(() => ({ version: offer?.version ?? 0 }));
  const [form, setForm] = useState({
    amount: offer?.salary?.amount ?? "", currency: offer?.salary?.currency ?? "MYR", period: offer?.salary?.period ?? "month",
    startDate: offer?.startDate ?? "", expiresOn: offer?.expiresOn ?? "", terms: offer?.terms ?? "",
  });
  /** Reads the offers again, then closes: the card shows, and its pencil opens, what is saved now (also a teammate's change). */
  const readAgain = async () => {
    await queryClient.invalidateQueries({ queryKey: offersKey });
    await queryClient.invalidateQueries({ queryKey: ["applications"] }); // a new offer moves the stage to offer
    onDone();
  };
  const save = useMutation({
    mutationFn: async () => {
      const amount = form.amount.replace(/[,\s]/g, "");
      const salary = amount ? { amount, currency: form.currency.trim().toUpperCase(), period: form.period } : null;
      if (offer) {
        return unwrap(await api.PATCH("/v1/offers/{offerId}", {
          params: { path: { offerId: offer.id } },
          body: {
            version: opened.version, startDate: form.startDate || null, expiresOn: form.expiresOn || null, terms: form.terms.trim() || null,
            ...(withSalary ? { salary } : {}),
          },
        }));
      }
      return unwrap(await api.POST("/v1/applications/{applicationId}/offers", {
        params: { path: { applicationId } },
        body: {
          ...(form.startDate ? { startDate: form.startDate } : {}), ...(form.expiresOn ? { expiresOn: form.expiresOn } : {}),
          ...(form.terms.trim() ? { terms: form.terms.trim() } : {}), ...(withSalary && salary ? { salary } : {}),
        },
      }));
    },
    onMutate: () => { remove.reset(); },
    onSuccess: readAgain,
  });
  const remove = useMutation({
    mutationFn: async (id: string) =>
      unwrap(await api.POST("/v1/offers/{offerId}/steps", { params: { path: { offerId: id } }, body: { version: opened.version, step: "withdraw" } })),
    onMutate: () => { save.reset(); },
    onSuccess: readAgain,
  });
  const busy = save.isPending || remove.isPending;
  const errors = fieldErrors(save.error);
  const undone = offer && UNDONE[offer.status];
  const asksAgain = offer?.status !== "sent" && !permissions.includes("offers:approve");
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => { setForm((f) => ({ ...f, [key]: e.target.value })); };
  return (
    <form className="panel form-grid" aria-label={offer ? "Change offer" : "Make offer"} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {withSalary && (
        <>
          <datalist id="offer-currencies">{CURRENCIES.map((c) => <option key={c} value={c} />)}</datalist>
          <Field label="Salary" error={errors["salary.amount"]}><input inputMode="decimal" value={form.amount} onChange={set("amount")} /></Field>
          <Field label="Currency"><input list="offer-currencies" className="code" value={form.currency} onChange={set("currency")} /></Field>
          <Field label="Per">
            <select value={form.period} onChange={set("period")}>
              {keysOf(PAY_PERIOD).map((p) => <option key={p} value={p}>{PAY_PERIOD[p]}</option>)}
            </select>
          </Field>
        </>
      )}
      <Field label="Start date"><input type="date" value={form.startDate} onChange={set("startDate")} /></Field>
      <Field label="Answer by"><input type="date" value={form.expiresOn} onChange={set("expiresOn")} /></Field>
      <label className="field full">Other terms<textarea rows={3} value={form.terms} onChange={set("terms")} /></label>
      {undone && <p className="full warning">Once changed, the offer is no longer {undone}{asksAgain && ": ask for approval again"}.</p>}
      <SaveError error={save.error ?? remove.error} shown={["salary.amount"]} onReload={() => { void readAgain(); }} />
      <div className="row full">
        <button type="submit" disabled={busy}>{offer ? "Save" : "Save offer"}</button>
        <button type="button" className="link" onClick={onCancel ?? onDone}>Cancel</button>
        {offer && (
          <button type="button" className="danger-quiet push-right" disabled={busy}
            onClick={() => { if (window.confirm(`Remove the offer to ${offer.candidateName} for ${offer.jobTitle}? Their stage on the job stays as it is.`)) remove.mutate(offer.id); }}>
            Remove offer
          </button>
        )}
      </div>
    </form>
  );
}
