// What the Companies list is narrowed to, as the page keeps it and as the
// server takes it (its list, its export and its counts alike).
import type { Schemas } from "../../api/client";

export type CompanyFilters = {
  type: "" | Schemas["CompanyType"];
  category: string;
  stale: boolean;
  /** They advertise jobs, and have none with us. */
  hiringElsewhere: boolean;
  /** Nobody in touch with them for so many days. */
  quietDays: number | null;
};

export const NO_COMPANY_FILTERS: CompanyFilters = { type: "", category: "", stale: false, hiringElsewhere: false, quietDays: null };

/** Only what is chosen, in the server's names. */
export const companyFilter = (f: CompanyFilters, folder: string | null | undefined): Omit<Schemas["CompanyFilter"], "owners"> => ({
  ...(f.type ? { type: f.type } : {}),
  ...(f.category ? { category: f.category } : {}),
  ...(f.stale ? { stale: true } : {}),
  ...(f.hiringElsewhere ? { hiringElsewhere: true } : {}),
  ...(f.quietDays !== null ? { quietDays: f.quietDays } : {}),
  ...(folder ? { folder } : {}),
});
