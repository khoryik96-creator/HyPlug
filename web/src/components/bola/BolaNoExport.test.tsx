// Bola never exports (1.240.0): an answer is shown as plain text, never as a
// link, a download or a file, whatever it holds; and Bola has no Export button.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const text = "name,title,city\nCandidate 1,Accountant,Kuala Lumpur\nCandidate 2,Auditor,Penang\n[download](data:text/csv,a,b) or blob:https://x.example/1 or file:///tmp/c.csv";
const people = [{ label: "Candidate 1", candidateId: "can_dana", name: "Dana Lim" }, { label: "Candidate 2", candidateId: "can_arif", name: "Arif Rahman" }];

beforeEach(() => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled: true, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [{ id: "asa_x", subjectType: "chat", subjectId: "me", kind: "question",
      question: "Export my candidates to a CSV", status: "done", answer: text, error: null, people, actions: [], createdAt: "2026-12-20T03:30:00Z" }] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Bola never exports", () => {
  it("shows an answer as plain text: no link, no download, no file, and no Export button", async () => {
    const createObjectURL = vi.fn();
    const had = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true, writable: true });
    renderWithClient(<Bola permissions={["assistant:use", "candidates:export"]} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    expect(await within(chat).findByText(/Dana Lim,Accountant/)).toBeTruthy();
    expect(chat.querySelector("[download]")).toBeNull();
    for (const a of Array.from(chat.querySelectorAll("a"))) {
      expect(a.getAttribute("href") ?? "").not.toMatch(/^(data|blob|file):/i);
    }
    expect(chat.querySelectorAll("a").length, "no link at all in an answer").toBe(0);
    for (const name of [/export/i, /download/i, /^save/i]) {
      expect(within(chat).queryByRole("button", { name })).toBeNull();
    }
    expect(createObjectURL).not.toHaveBeenCalled();
    if (had) Object.defineProperty(URL, "createObjectURL", had);
    else Reflect.deleteProperty(URL, "createObjectURL");
  });
});
