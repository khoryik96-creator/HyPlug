// Settings › General › Careers page address (1.181.0): the address was made
// from the company name at sign-up ("hiringplug-trial"); an owner or admin
// changes it here. The addresses it had before keep working: links already
// shared move to the new one.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, unwrap } from "../api/client";
import { careersUrl } from "../careersRoute";
import { ErrorMessage } from "./ErrorMessage";
import { fieldErrors } from "./forms";

/** An address as typed, tidied as the server does: "Hyppies Recruitment" -> hyppies-recruitment. */
export function tidySlug(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function CareersAddress() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const [typed, setTyped] = useState<string | null>(null);
  const saved = me.data?.tenant.careersSlug ?? "";
  const value = typed ?? saved;
  const slug = tidySlug(value);
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PUT("/v1/agency/careers-address", { body: { slug: value } })),
    // The address saved shows at once (1.182.2), not the one before until the company is read again.
    onSuccess: async (tenant) => {
      queryClient.setQueryData(["me"], (old: typeof me.data) => (old ? { ...old, tenant } : old));
      setTyped(null);
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
  const errors = fieldErrors(save.error);
  return (
    <section className="panel" aria-label="Careers page">
    <h3>Careers page</h3>
    <form className="careers-address" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <label className="field">Careers page address
        <input value={value} maxLength={80} onChange={(e) => { setTyped(e.target.value); }} />
      </label>
      {errors.slug && <small className="error">{errors.slug}</small>}
      <p className="muted small">
        Your careers page: <a href={careersUrl(window.location.origin, slug || saved)} target="_blank" rel="noreferrer">
          {careersUrl(window.location.origin, slug || saved)}</a>. Links you shared at an address it had before keep working.
      </p>
      <div className="row">
        <button type="submit" disabled={save.isPending || typed === null || slug === saved}>Save</button>
        {save.isSuccess && <span role="status" className="muted">Saved.</span>}
      </div>
      <ErrorMessage error={errors.slug ? null : save.error} />
    </form>
    </section>
  );
}
