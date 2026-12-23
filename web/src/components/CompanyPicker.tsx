import { api, unwrap } from "../api/client";
import { companiesKey } from "../api/keys";
import { type Picked, SearchPicker } from "./SearchPicker";
import { withCountry } from "./CountryTag";

export type PickedCompany = Picked;

/** Choose a company by typing part of its name; with onAdd, or add one by the name typed (the job form, 1.201.0; the contact form, 1.212.0); start: what the search begins with. */
export function CompanyPicker({ onAdd, ...props }: {
  id?: string;
  value: PickedCompany | null;
  onChange: (company: PickedCompany | null) => void;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  onAdd?: ((typed: string) => void) | undefined;
  start?: string | undefined;
}) {
  return (
    <SearchPicker
      {...props}
      queryKey={companiesKey}
      placeholder="Search companies"
      noMatch={onAdd ? "No company matches." : "No company matches. Add it under Companies first."}
      add={onAdd && { label: (typed) => `Add company “${typed}”`, onAdd }}
      search={async (q) =>
        unwrap(await api.GET("/v1/companies", { params: { query: { q, limit: 8 } } })).items.map((c) => ({ id: c.id, name: withCountry(c.name, c.country), detail: c.city }))}
    />
  );
}
