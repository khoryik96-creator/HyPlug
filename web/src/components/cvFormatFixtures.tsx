// For the tests of how a CV is formatted, kept for the person
// (cvFormatChoices.test.tsx, cvFormatTabs.test.tsx): both screens, and a
// server that keeps one person's settings.
import { cleanup } from "@testing-library/react";
import { vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok } from "../test-utils";
import { BatchFormat } from "./BatchFormat";
import { FormatCv } from "./FormatCv";

export type Choices = Schemas["CvFormatChoices"];
/** Where the browser remembered the summary's choices before they were kept for the person. */
export const BROWSER = "hiringplug.studio.summary";
export const KEPT: Choices = { alignment: "justify", summary: true, summaryLength: "detailed", summaryFocus: "technology" };

/** The screens that format a CV: their name, the button and the form. */
export const SCREENS: [string, string, () => React.ReactElement][] = [
  ["one candidate's CV", "Format CV", () => <FormatCv candidateId="cand_1" permissions={["cvformats:create"]} onDone={vi.fn()} />],
  ["several at once", "Format 2 CVs", () => <BatchFormat people={[{ candidateId: "cand_1", name: "Dana Lim" }, { candidateId: "cand_2", name: "Arif Rahman" }]} onClose={vi.fn()} />],
];

/** The person's own settings on the server, as every screen reads and saves them. */
export const server: { cvFormat?: Choices | undefined; read: () => Promise<never>; save: (body: { cvFormat: Choices }) => Promise<never> } = {
  read: () => Promise.reject(new Error("startServer() first")),
  save: () => Promise.reject(new Error("startServer() first")),
};
/** The settings as the server answers with them. */
export const answer = () => ok({ candidateColumns: null, dashboardBlocks: null, ...(server.cvFormat && { cvFormat: server.cvFormat }) });

/** Before each test: nothing kept, here or on the server. */
export function startServer() {
  localStorage.removeItem(BROWSER);
  server.cvFormat = undefined;
  server.read = () => Promise.resolve(answer());
  server.save = (body) => { server.cvFormat = body.cvFormat; return Promise.resolve(answer()); };
}
/** After each test. */
export function stopServer() {
  cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.removeItem(BROWSER);
}

export const get = () => vi.spyOn(api, "GET").mockImplementation(((path: string) => path === "/v1/me/preferences" ? server.read()
  : Promise.resolve(ok({ items: [{ id: "doc_1", source: "original", contentType: "application/pdf", fileName: "Dana Lim.pdf", createdAt: "2026-12-01T00:00:00Z" }] }))) as never);
export const post = () => vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/studio-cvs/batch" ? { items: [] } : { id: "scv_1", status: "queued" }))) as never);
export const put = () => vi.spyOn(api, "PUT").mockImplementation(((_: string, init: { body: { cvFormat: Choices } }) => server.save(init.body)) as never);
