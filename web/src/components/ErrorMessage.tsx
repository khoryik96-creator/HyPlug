import type { ReactNode } from "react";

import { ApiError } from "../api/client";
import { fieldErrors } from "./forms";
import { errorText, refusedText } from "./refused";

/** A field's API name in words: linkedinUrl → LinkedIn, registrationNumber → Registration number. */
function fieldWords(field: string): string {
  if (field === "linkedinUrl") return "LinkedIn";
  if (field === "companyId") return "Company";
  if (field === "rememberDays") return "Remember this browser";
  const words = field.replace(/([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Shows what went wrong, with the request ID support needs to find the logs.
 * `children` adds details or actions inside the same alert. `fields` lists
 * which fields the server refused, for actions with no form to show them on
 * (a contact added from Find HR, say, when Settings made a field mandatory).
 * Refused for the role: which permission to ask an admin for (refused.ts), and
 * no reference, as there is nothing to look up.
 */
export function ErrorMessage({ error, children, fields = false }: { error: unknown; children?: ReactNode; fields?: boolean }) {
  if (error === null || error === undefined) return null;
  const message = error instanceof Error ? errorText(error) : "Something went wrong.";
  const problems = fields ? Object.entries(fieldErrors(error)) : [];
  return (
    <div role="alert" className="error">
      <p>{message}</p>
      {problems.length > 0 && (
        <ul>{problems.map(([field, problem]) => <li key={field}>{fieldWords(field)}: {problem}</li>)}</ul>
      )}
      {children}
      {error instanceof ApiError && refusedText(error) === null && (
        <p className="muted">
          Reference: <code>{error.requestId}</code>
        </p>
      )}
    </div>
  );
}
