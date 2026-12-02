import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { ImportCvButton } from "./ImportCvButton";
import { type CvImportEntry, DONE_GREEN_MS, messageState, resetCvImports } from "./outlookCvImports";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetCvImports();
  window.localStorage.removeItem("hiringplug.outlook.cvImports");
});

const now = Date.parse("2026-12-02T08:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();
const entry = (over: Partial<CvImportEntry>): CvImportEntry => ({
  userId: "usr_1", messageId: "omg_1", attachmentId: "att_1", fileName: "Nadia.pdf", status: "created", at: ago(10 * 60_000), seen: true, ...over,
});

it("shows a message green only for a while after its CV was made, then plain again", () => {
  expect(messageState([entry({ doneAt: ago(60_000) })], "omg_1", now)).toBe("done");
  expect(messageState([entry({ doneAt: ago(DONE_GREEN_MS + 1000) })], "omg_1", now), "five minutes on: no green outline").toBeUndefined();
  expect(messageState([entry({})], "omg_1", now), "one made before this was kept: no green outline").toBeUndefined();
  expect(messageState([entry({ status: "reading" })], "omg_1", now), "in progress stays orange").toBe("importing");
  expect(messageState([entry({ status: "failed" })], "omg_1", now), "a failure stays red until tried again").toBe("failed");
  expect(messageState([entry({ doneAt: ago(DONE_GREEN_MS + 1000) }), entry({ attachmentId: "att_2", doneAt: ago(1000) })], "omg_1", now)).toBe("done");
  expect(messageState([entry({ doneAt: ago(1000) })], "omg_other", now)).toBeUndefined();
});

it("keeps the tick on an attachment made long ago, without the green outline", async () => {
  const me = testMe(["intake:create"]);
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? me : { lists: [] }))) as never);
  const at = new Date(Date.now() - 2 * DONE_GREEN_MS).toISOString();
  window.localStorage.setItem("hiringplug.outlook.cvImports", JSON.stringify([
    entry({ userId: me.user.id, attachmentId: "old", fileName: "Old.pdf", at, doneAt: at }),
    entry({ userId: me.user.id, attachmentId: "new", fileName: "New.pdf", at: new Date().toISOString(), doneAt: new Date().toISOString() }),
  ]));
  const file = (id: string, fileName: string) => ({ id, fileName, sizeBytes: 4000, downloadable: true, savable: true });
  renderWithClient(<>
    <ImportCvButton userId={me.user.id} messageId="omg_1" file={file("old", "Old.pdf")} />
    <ImportCvButton userId={me.user.id} messageId="omg_1" file={file("new", "New.pdf")} />
  </>);
  const old = await screen.findByLabelText("Uploaded: Old.pdf");
  expect(old.className).toContain("imported");
  expect(old.className).not.toContain("done");
  expect(old.querySelector("svg"), "still ticked").not.toBeNull();
  expect(screen.getByLabelText("Uploaded: New.pdf").className, "just made: green").toContain("done");
});
