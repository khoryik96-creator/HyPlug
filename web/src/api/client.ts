// The typed API client. Every path, parameter and response type comes from
// schema.d.ts, generated from the shared contract (`task gen`): if the backend
// changes a field, this app stops compiling where it uses that field.
import createClient from "openapi-fetch";

import { getToken } from "../auth";
import type { components, paths } from "./schema";

export type Schemas = components["schemas"];
export type Candidate = Schemas["Candidate"];
export type CandidateSummary = Schemas["CandidateSummary"];
export type Compensation = Schemas["Compensation"];
export type Company = Schemas["Company"];
export type CompanySummary = Schemas["CompanySummary"];
export type Contact = Schemas["Contact"];
export type ContactSummary = Schemas["ContactSummary"];
export type JobOrder = Schemas["JobOrder"];
export type JobOrderSummary = Schemas["JobOrderSummary"];
export type Application = Schemas["Application"];
export type Note = Schemas["Note"];
export type ActivityEntry = Schemas["ActivityEntry"];
export type Document = Schemas["Document"];
export type Me = Schemas["Me"];
export type Permission = Schemas["Permission"];
export type ErrorBody = Schemas["Error"];

export const api = createClient<paths>({ baseUrl: "" });

/** Aborts the reads on their way (dropReads). */
let reads = new AbortController();

/**
 * Drops the reads on their way: the session is about to end, and the server
 * would refuse one that arrives after it (a 401). React Query's cancelQueries
 * aborts only those of queries that take its signal; most take none.
 */
export function dropReads(): void {
  reads.abort();
  reads = new AbortController();
}

api.use({
  onRequest({ request }) {
    const token = getToken();
    if (token) request.headers.set("Authorization", `Bearer ${token}`);
    // Without AbortSignal.any (Safari and iOS before 17.4, which the build still supports) a read only goes on to its end.
    return request.method === "GET" && "any" in AbortSignal ? new Request(request, { signal: AbortSignal.any([request.signal, reads.signal]) }) : request;
  },
});

/** An error response from the API, with its stable code and request ID. */
export class ApiError extends Error {
  readonly code: Schemas["ErrorCode"];
  readonly requestId: string;
  readonly details: Record<string, unknown>;

  constructor(body: ErrorBody) {
    super(body.error.message);
    this.name = "ApiError";
    this.code = body.error.code;
    this.requestId = body.error.requestId;
    this.details = body.error.details ?? {};
  }
}

/** A failure without the API's own answer (a gateway gave up waiting, 5xx): what was asked may be done or not. */
export class UnclearError extends Error {}

/** What the web server answers while the API behind it is away (an update, the server starting again). */
const NOT_ANSWERING = [502, 503];
const AWAY = "HyPlug is not answering right now. It usually comes back within a minute.";

/** Returns the data of a call, or throws ApiError for an error response. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.data !== undefined) return result.data;
  // 204 No Content (a delete): done, with nothing to return.
  if (result.response.status === 204) return undefined as T;
  if (isErrorBody(result.error)) throw new ApiError(result.error);
  if (NOT_ANSWERING.includes(result.response.status)) throw new UnclearError(AWAY);
  const why = `Unexpected response ${String(result.response.status)}`;
  throw result.response.status >= 500 ? new UnclearError(why) : new Error(why);
}

/**
 * Throws for a failed response from a plain fetch (uploads, files): the
 * API's own error when it sent one, else what the status says (a proxy in
 * front may answer with a page, not JSON: a file too large, a gateway down).
 */
export async function throwFor(res: Response): Promise<never> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined; // not JSON
  }
  if (isErrorBody(body)) throw new ApiError(body);
  if (res.status === 413) throw new Error("The file is too large to upload.");
  if (NOT_ANSWERING.includes(res.status)) throw new UnclearError(AWAY);
  const why = `The server answered ${String(res.status)}: try again in a moment.`;
  throw res.status >= 500 ? new UnclearError(why) : new Error(why);
}

function isErrorBody(value: unknown): value is ErrorBody {
  return typeof value === "object" && value !== null && "error" in value;
}
