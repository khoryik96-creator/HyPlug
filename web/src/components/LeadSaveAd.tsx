// Leads › Job leads › + Save a lead: an ad found anywhere (LinkedIn, JobStreet,
// a newspaper), by hand. An ad saved already (the same address) is not saved
// twice: the form offers to open its lead.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, unwrap } from "../api/client";
import { jobLeadsKey } from "./LeadRow";
import { SaveError } from "./SaveError";

const EMPTY = { companyName: "", title: "", location: "", url: "", postedOn: "", notes: "", adText: "" };

export function LeadSaveAd({ onDone, onOpen }: { onDone: () => void; onOpen: (leadId: string) => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const save = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/job-leads", {
      body: {
        companyName: form.companyName, title: form.title,
        ...(form.location.trim() ? { location: form.location } : {}), ...(form.url.trim() ? { url: form.url.trim() } : {}),
        // The start of the chosen day where the user is: lists show the
        // posted day as the viewer's own, so it reads back as typed.
        ...(form.postedOn ? { postedAt: new Date(`${form.postedOn}T00:00:00`).toISOString() } : {}),
        ...(form.notes.trim() ? { notes: form.notes } : {}), ...(form.adText.trim() ? { adText: form.adText } : {}),
      },
    })),
    onSuccess: async (saved) => {
      setForm(EMPTY);
      await queryClient.invalidateQueries({ queryKey: jobLeadsKey });
      onDone();
      onOpen(saved.id);
    },
  });
  const existing = save.error instanceof ApiError && save.error.code === "JOB_LEAD_EXISTS" ? save.error.details.existingLeadId : undefined;
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => { setForm({ ...form, [k]: e.target.value }); };
  return (
    <form className="panel form-grid" aria-label="Save an ad" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h4 className="full">Save an ad you found</h4>
      <label className="field">Company<input required value={form.companyName} onChange={set("companyName")} /></label>
      <label className="field">Job<input required value={form.title} onChange={set("title")} /></label>
      <label className="field">Where<input value={form.location} onChange={set("location")} /></label>
      <label className="field">Ad address<input value={form.url} placeholder="https://..." onChange={set("url")} /></label>
      <label className="field">Posted on<input type="date" value={form.postedOn} onChange={set("postedOn")} /></label>
      <label className="field">Notes<input value={form.notes} onChange={set("notes")} /></label>
      <label className="field full">The ad's text (optional)
        <textarea rows={3} maxLength={40000} value={form.adText} placeholder="Paste the ad, to keep it with the lead" onChange={set("adText")} />
      </label>
      {typeof existing === "string" ? (
        <p className="warning full">
          This ad is saved already.{" "}
          <button type="button" className="link" onClick={() => { onDone(); onOpen(existing); }}>Open its lead</button>
        </p>
      ) : <SaveError error={save.error} shown={[]} onReload={() => undefined} />}
      <div className="row full">
        <button type="submit" className="primary" disabled={save.isPending}>Save lead</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
