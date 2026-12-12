// Leads › Today (1.179.0): the morning search of JobStreet for the titles of
// the agency's open jobs. It says how today's stands; those who manage leads
// turn it on or off and say where it looks, and it starts by itself when it
// is due and one of them opens Today (once a day for the whole agency).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";

type Morning = Schemas["LeadMorning"];

export const leadInboxKey = ["job-leads", "inbox"] as const;

/** How today's morning search stands, in words. */
export function morningLine(m: Morning): string {
  const titles = m.titles.join(", ");
  switch (m.state) {
    case "off": return "The morning search is off.";
    case "unavailable": return m.note ?? "The morning search cannot run.";
    case "due": return `Searching JobStreet in ${m.region} for ${titles} starts now.`;
    case "queued": case "running": return `Searching JobStreet in ${m.region} for ${titles}…`;
    case "done": {
      const added = m.added === 0 ? "none new" : `${String(m.added)} new`;
      return `This morning's search of JobStreet in ${m.region} for ${titles} found ${String(m.found)} ${m.found === 1 ? "ad" : "ads"} (${added}).`;
    }
    case "failed": return `This morning's search did not finish: ${m.note ?? "try again tomorrow"}`;
  }
}

export function LeadMorning({ morning, canManage }: { morning: Morning; canManage: boolean }) {
  const queryClient = useQueryClient();
  const refresh = async () => { await queryClient.invalidateQueries({ queryKey: leadInboxKey }); };
  const start = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/job-leads/inbox/morning-search", {})),
    onSettled: refresh,
  });
  const save = useMutation({
    mutationFn: async (body: Schemas["LeadMorningSettingInput"]) => unwrap(await api.PUT("/v1/job-leads/inbox/setting", { body })),
    onSuccess: async () => { setEditing(false); await refresh(); },
  });
  const [editing, setEditing] = useState(false);
  const [region, setRegion] = useState(morning.region);
  // Due: started once, by itself (the server keeps it to once a day).
  const asked = useRef(false);
  useEffect(() => {
    if (morning.state === "due" && canManage && !asked.current) {
      asked.current = true;
      start.mutate();
    }
  }, [morning.state, canManage, start]);

  const going = morning.state === "queued" || morning.state === "running" || start.isPending;
  return (
    <section className="lead-morning panel" aria-label="Morning search">
      <div className="lead-morning-line">
        <span className={`lead-morning-dot ${morning.state}`} aria-hidden="true" />
        <p className="small" role="status">{start.isPending ? "Starting the morning search…" : morningLine(morning)}</p>
        {going && <span className="lead-morning-spin" aria-hidden="true" />}
        {canManage && !editing && (
          <button type="button" className="link small" onClick={() => { setRegion(morning.region); setEditing(true); }}>
            {morning.enabled ? "Change" : "Turn on"}
          </button>
        )}
      </div>
      {!morning.enabled && morning.state === "off" && (
        <p className="muted small lead-morning-help">Turned on, HyPlug searches JobStreet every morning for the titles of your newest open jobs, and the ads it
          finds come in here. Each search counts against your monthly internet searches (Settings › Integrations).</p>
      )}
      {editing && (
        <form className="lead-morning-form row" onSubmit={(e) => { e.preventDefault(); save.mutate({ enabled: true, region }); }}>
          <label className="small">Where
            <input value={region} maxLength={60} required onChange={(e) => { setRegion(e.target.value); }} />
          </label>
          <button type="submit" disabled={save.isPending || region.trim() === ""}>{morning.enabled ? "Save" : "Turn on"}</button>
          {morning.enabled && (
            <button type="button" className="secondary" disabled={save.isPending} onClick={() => { save.mutate({ enabled: false, region: morning.region }); }}>Turn off</button>
          )}
          <button type="button" className="link" onClick={() => { setEditing(false); }}>Cancel</button>
        </form>
      )}
      <ErrorMessage error={start.error ?? save.error} />
    </section>
  );
}
