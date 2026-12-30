// A company's category where companies are listed: a chip in its colour, and for
// those who may change it a dropdown of the same look, saved as soon as another
// is picked (1.302.0). A company's own page has them all on its card
// (CompanyBanner.tsx).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { api, type CompanySummary, unwrap } from "../api/client";
import { keepSaved } from "../api/keepSaved";
import { activityKey, companiesKey, companyKey } from "../api/keys";
import { chipStyle, UNKNOWN_CATEGORY } from "./companyCategory";
import { ErrorMessage } from "./ErrorMessage";
import { useCan } from "./useCan";
import { useFieldSettings } from "./useFieldSettings";

export function CategoryPick({ company: c, children }: {
  company: Pick<CompanySummary, "id" | "name" | "category">;
  /** How those who may not change it see it, where that is not the chip. */
  children?: ReactNode;
}) {
  const queryClient = useQueryClient(), fs = useFieldSettings();
  const mayEdit = useCan("companies:update"), mayPick = useCan("companies.category:update");
  const save = useMutation({
    mutationFn: async (picked: string) => {
      const params = { path: { companyId: c.id } };
      // A list does not say a company's version, and is minutes old: read now, what someone else has changed since stays and is no obstacle.
      const { version } = unwrap(await api.GET("/v1/companies/{companyId}", { params }));
      return unwrap(await api.PATCH("/v1/companies/{companyId}", { params, body: { version, category: picked === UNKNOWN_CATEGORY ? null : picked } }));
    },
    onSuccess: async (saved) => {
      void keepSaved(queryClient, companyKey(c.id), saved);
      void queryClient.invalidateQueries({ queryKey: activityKey("company", c.id) });
      await queryClient.invalidateQueries({ queryKey: companiesKey });
    },
  });
  const shown = save.isPending ? save.variables : c.category ?? UNKNOWN_CATEGORY; // the choice, until the list says it too
  const { background, ...look } = chipStyle(fs.color("company_category", shown));
  if (!mayEdit || !mayPick) return children ?? <span className="category-chip" style={{ background, ...look }}>{fs.label("company_category", shown)}</span>;
  return (
    <>
      <select className="category-chip" style={{ backgroundColor: background, ...look }} aria-label={`Category of ${c.name}`} title="Change the category"
        value={shown} disabled={save.isPending} onChange={(e) => { save.mutate(e.target.value); }}>
        {fs.options("company_category", shown).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
      <ErrorMessage error={save.error} fields />
    </>
  );
}
