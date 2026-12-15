// Saving an edited company: with the version it was opened with, or over a
// change the AI made to its industry alone since (CompanyForm).
import { api, ApiError, type Company, unwrap } from "../api/client";
import { companyFields, type CompanyFormState, formFromCompany } from "./companyFormState";
import { sameBody } from "./forms";

type Fields = ReturnType<typeof companyFields>;

/** A company's fields but its industry (left as saved). */
function withoutIndustry(fields: Fields): Fields {
  const out = { ...fields };
  delete out.industry;
  delete out.industrySelections;
  return out;
}

/**
 * Saves `fields` (from `form`) over company `id` as opened (`openedForm` at
 * `version`). The AI may have picked the industry since the form opened (a
 * new company): when that is all that changed, and the form leaves the
 * industry as it was, it saves over it, keeping both.
 */
export async function saveCompanyEdit(id: string, version: number, openedForm: CompanyFormState, form: CompanyFormState, fields: Fields): Promise<Company> {
  const patch = async (body: Fields, at: number) =>
    unwrap(await api.PATCH("/v1/companies/{companyId}", { params: { path: { companyId: id } }, body: { ...body, version: at } }));
  try {
    return await patch(fields, version);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== "CONFLICT_STALE_VERSION") throw err;
    const latest = unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId: id } } }));
    const industryUntouched = form.industry === openedForm.industry && sameBody(form.industrySelections ?? null, openedForm.industrySelections ?? null);
    if (!industryUntouched || !sameBody(withoutIndustry(companyFields(openedForm)), withoutIndustry(companyFields(formFromCompany(latest))))) throw err;
    return await patch(withoutIndustry(fields), latest.version);
  }
}
