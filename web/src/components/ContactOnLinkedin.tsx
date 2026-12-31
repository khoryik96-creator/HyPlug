// A contact on LinkedIn, on their Employment check (1.307.0, the owner's ask;
// their profile was dropped as a PDF before): found with the search Add contact
// has, by their name at their company. The one picked is kept on the contact at
// once, and with the companion HyPlug then looks whether they still work there.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ApiError, api, type Contact, unwrap } from "../api/client";
import { keepSaved } from "../api/keepSaved";
import { contactKey, contactsKey } from "../api/keys";
import { useCompanion } from "../companion";
import { ContactLinkedinSearch } from "./ContactLinkedinSearch";
import { ErrorMessage } from "./ErrorMessage";
import { LinkedinCheckResult, useLinkedinChecks } from "./LinkedinChecks";

/** canEdit: may change the contact (not while their form is open: the change would make its save stale). */
export function ContactOnLinkedin({ contact: c, canEdit }: { contact: Contact; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const companion = useCompanion();
  const [again, setAgain] = useState(false); // the profile on them is someone else's: searching once more
  const company = { id: c.companyId, name: c.companyName };
  const checks = useLinkedinChecks({ contactId: c.id, at: company, label: "Check on LinkedIn now" });
  const keep = useMutation({
    mutationFn: async (linkedinUrl: string) =>
      unwrap(await api.PATCH("/v1/contacts/{contactId}", { params: { path: { contactId: c.id } }, body: { version: c.version, linkedinUrl } })),
    onSuccess: async (saved) => {
      await keepSaved(queryClient, contactKey(c.id), saved);
      setAgain(false);
      void queryClient.invalidateQueries({ queryKey: contactsKey });
      void queryClient.invalidateQueries({ queryKey: ["contact", c.id, "similar"] }); // someone else here may have this profile
      if (companion.ready) void checks.run();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "CONFLICT_STALE_VERSION") void queryClient.invalidateQueries({ queryKey: contactKey(c.id) });
    },
  });
  const searching = canEdit && (!c.linkedinUrl || again);
  return (
    <section className="panel on-linkedin" aria-label="LinkedIn check">
      <h3>On LinkedIn</h3>
      {c.linkedinUrl ? (
        <p className="on-linkedin-who">
          <a href={c.linkedinUrl} target="_blank" rel="noreferrer">{c.linkedinUrl.replace(/^https:\/\/www\.linkedin\.com\/(in\/)?/, "")} ↗</a>
          {canEdit && (
            <button type="button" className="link small" disabled={keep.isPending} onClick={() => { keep.reset(); setAgain(!again); }}>
              {again ? "Keep this one" : "Not them? Search again"}
            </button>
          )}
        </p>
      ) : !canEdit && <p className="muted">Their LinkedIn profile is not on HyPlug yet.</p>}
      {searching && (
        <ContactLinkedinSearch firstName={c.firstName} lastName={c.lastName} company={company} value="" busy={keep.isPending}
          onPick={(p) => { keep.mutate(p.url); }} onLink={(url) => { keep.mutate(url); }} />
      )}
      <ErrorMessage error={keep.error} fields />
      {c.linkedinUrl && !searching && <>
        {!checks.said && c.linkedinCheck && <LinkedinCheckResult check={c.linkedinCheck} />}
        {canEdit && <div className="linkedin-checks">{checks.panel}{checks.button}</div>}
      </>}
    </section>
  );
}
