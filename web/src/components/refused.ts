// What someone's role may not do, said plainly: what it is, who can allow it
// and the permission's name in Settings › Roles & access, instead of "You do
// not have permission to do this." (the owner could not find what to tick).
import { ApiError, type Permission } from "../api/client";

/**
 * The permissions people are refused in the middle of their work: each one's name (its description in
 * Roles & access, from the contract, starts with it: refused.test.ts) and what a role without it can't do.
 */
export const NAMED: Partial<Record<Permission, { name: string; cannot: string }>> = {
  "notes:update": { name: "Edit notes", cannot: "edit notes" },
  "notes:delete": { name: "Delete notes", cannot: "delete notes" },
  "notes.any:update": { name: "Edit anyone's notes", cannot: "edit someone else's note" },
  "notes.any:delete": { name: "Delete anyone's notes", cannot: "delete someone else's note" },
  "intake:create": { name: "Import CVs", cannot: "import CVs" },
  "candidates:create": { name: "Add candidates", cannot: "add candidates" },
  "jobs:create": { name: "Add jobs", cannot: "add jobs" },
  "settings:read": { name: "See dropdowns and fields", cannot: "see the company's dropdowns" },
};

/** "Your role can't edit notes. An admin can allow it in Settings › Roles & access (Edit notes)." cannot: said otherwise here. */
export function notAllowed(permission: Permission, cannot = NAMED[permission]?.cannot ?? "do this"): string {
  return `Your role can't ${cannot}. An admin can allow it in Settings › Roles & access (${NAMED[permission]?.name ?? permission}).`;
}

/** The same for a request the server refused for lack of one of those; null for any other error (shown as it is). */
export function refusedText(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== "FORBIDDEN") return null;
  const asked = error.details.permission;
  return typeof asked === "string" && asked in NAMED ? notAllowed(asked as Permission) : null;
}

/** An error in a line: which permission to ask for when the role was refused, else what it says. */
export function errorText(error: unknown): string {
  return refusedText(error) ?? (error instanceof Error ? error.message : String(error));
}
