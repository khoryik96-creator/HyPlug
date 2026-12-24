// Small helpers shared by the edit forms.
import { ApiError } from "../api/client";

/**
 * Problems found in the browser before anything is sent. They have the same
 * shape as the API's VALIDATION_FAILED details, so both are shown the same way.
 */
export class FormInvalid extends Error {
  constructor(readonly fields: Record<string, string>) {
    super("Some fields need attention.");
    this.name = "FormInvalid";
  }
}

/** API field path -> message (e.g. "workAuthorization.basis"), from VALIDATION_FAILED or FormInvalid. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (error instanceof FormInvalid) return error.fields;
  if (!(error instanceof ApiError) || error.code !== "VALIDATION_FAILED") return {};
  const fields = error.details.fields;
  if (!Array.isArray(fields)) return {};
  const out: Record<string, string> = {};
  for (const f of fields as unknown[]) {
    if (typeof f === "object" && f !== null && "field" in f && "message" in f) {
      // About the industries chosen or the current one of them: both are the one field.
      out[String(f.field).replace(/^industrySelections\..*/, "industrySelections")] = String(f.message);
    }
  }
  return out;
}

/** The words of a field the server refused (skills not in the company's list), from VALIDATION_FAILED; none otherwise. */
export function refusedValues(error: unknown, field: string): string[] {
  if (!(error instanceof ApiError) || error.code !== "VALIDATION_FAILED" || !Array.isArray(error.details.fields)) return [];
  return (error.details.fields as { field?: unknown; values?: unknown }[]).flatMap((f) => (
    f.field === field && Array.isArray(f.values) ? f.values.map(String) : []));
}

/** "" becomes null, so clearing an input clears the field. */
export function orNull(value: string): string | null {
  const v = value.trim();
  return v === "" ? null : v;
}

/** Whether two request bodies built by the same function are equal, i.e. nothing changed. */
export function sameBody(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export const COUNTRIES = ["MY", "SG", "ID", "TH", "PH", "VN", "IN", "CN", "HK", "TW", "JP", "KR", "AU", "NZ", "GB", "US"];
export { CURRENCIES } from "./currencies";
