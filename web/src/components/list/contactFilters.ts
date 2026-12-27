// What the Contacts list is narrowed to, as the page keeps it and as the
// server takes it (its list, its export and its counts alike).
import type { Schemas } from "../../api/client";

/** "" any role; NOT_SET those without one; otherwise a role's key. */
export const NOT_SET = "-";

export type ContactFilters = {
  role: string;
  status: "" | Schemas["ContactStatus"];
  stale: boolean;
  withOpenJobs: boolean;
  /** Nobody in touch with them for so many days. */
  quietDays: number | null;
};

export const NO_CONTACT_FILTERS: ContactFilters = { role: "", status: "", stale: false, withOpenJobs: false, quietDays: null };

/** Only what is chosen, in the server's names. */
export const contactFilter = (f: ContactFilters, folder: string | null | undefined): Omit<Schemas["ContactFilter"], "owners"> => ({
  ...(f.role === NOT_SET ? { roleNotSet: true } : f.role ? { role: f.role } : {}),
  ...(f.status ? { status: f.status } : {}),
  ...(f.stale ? { stale: true } : {}),
  ...(f.withOpenJobs ? { withOpenJobs: true } : {}),
  ...(f.quietDays !== null ? { quietDays: f.quietDays } : {}),
  ...(folder ? { folder } : {}),
});
