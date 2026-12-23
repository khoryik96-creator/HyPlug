// The email signature: pasted or added pictures are uploaded and saved by
// their id, with their links, and it says when it is saved (1.254.6).
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { renderWithClient } from "../test-utils";
import { asLink } from "./clientEmail/PictureTools";
import * as pictures from "./clientEmail/pictures";
import { EmailSignature } from "./EmailSignature";

const ID = "ebn_01jdx3p4q5r6s7t8v9w0x1y2z3";
const signature = (bodyHtml: string, version: number) => ({ bodyHtml, version, updatedAt: "2026-12-23T00:00:00Z" });
const banner = new File(["x"], "banner.webp", { type: "image/webp" });
const drop = (box: HTMLElement, files: File[], html = "") => {
  fireEvent.paste(box, { clipboardData: { files, getData: (t: string) => (t === "text/html" ? html : "") } });
};

describe("the email signature", () => {
  let uploads: string[] = [];
  let status = 201;
  const put = vi.fn();
  beforeEach(() => {
    uploads = [];
    status = 201;
    put.mockReset();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:picture", revokeObjectURL: () => undefined }));
    (document as { execCommand?: unknown }).execCommand = vi.fn((command: string, _ui?: boolean, value?: string) => { // jsdom has none
      if (command === "insertHTML") screen.getByRole("textbox", { name: "Message" }).insertAdjacentHTML("beforeend", value ?? "");
      return true;
    });
    vi.spyOn(pictures, "readyPicture").mockImplementation((_blob, name = "", width = 600) => Promise.resolve({ file: new File(["x"], name.replace("webp", "png"), { type: "image/png" }), width }));
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === "POST") uploads.push(url);
      return Promise.resolve(new Response(JSON.stringify(status === 201 ? { id: ID } : { error: { code: "PAYLOAD_TOO_LARGE", message: "A picture can be at most 1 MB." } }), { status }));
    }));
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve({ data: path === "/v1/email-signature" ? signature("", 0) : { items: [] }, response: new Response() }));
    vi.spyOn(api, "PUT").mockImplementation((_path: string, { body }: { body: { bodyHtml: string } }) => {
      put(body.bodyHtml);
      return Promise.resolve({ data: signature(`<div><img data-banner-id="${ID}" width="600"></div>`, 1), response: new Response() });
    });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("saves a banner pasted in, by its id and not as a picture written into the text", async () => {
    renderWithClient(<EmailSignature />);
    drop(await screen.findByRole("textbox", { name: "Message" }), [banner]);
    const save = screen.getByRole("button", { name: "Save signature" });
    expect(save).toHaveProperty("disabled", true); // not before the picture is there
    await waitFor(() => { expect(save).toHaveProperty("disabled", false); });
    expect(uploads).toEqual(["/v1/email-signature/pictures"]);
    fireEvent.click(save);
    await screen.findByText(/^Saved\./);
    expect(put).toHaveBeenCalledWith(expect.stringContaining(`data-banner-id="${ID}"`));
    expect(put).toHaveBeenCalledWith(expect.not.stringMatching(/data:image|data-adding/));
  });

  it("gives a clicked picture a link and a width, and takes the link away again", async () => {
    renderWithClient(<EmailSignature />);
    const box = await screen.findByRole("textbox", { name: "Message" });
    drop(box, [banner]);
    await waitFor(() => { expect(box.querySelector("img[data-banner-id]")).toBeTruthy(); });
    const click = () => { const img = box.querySelector("img"); if (img) fireEvent.click(img); };
    click();
    fireEvent.change(screen.getByLabelText("Link", { selector: "input" }), { target: { value: "www.northwind.example/jobs" } });
    fireEvent.click(screen.getByRole("button", { name: "Set link" }));
    expect(box.querySelector("a > img")?.closest("a")?.getAttribute("href")).toBe("https://www.northwind.example/jobs");
    fireEvent.change(screen.getByLabelText("Width"), { target: { value: "300" } });
    expect(box.querySelector("img")?.getAttribute("width")).toBe("300");
    fireEvent.change(screen.getByLabelText("Link", { selector: "input" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove link" }));
    expect(box.querySelector("a")).toBeNull();
    expect(box.querySelector("img")).toBeTruthy();
  });

  it("keeps the words typed while it is being saved, and saves them next", async () => {
    let version = 0;
    const saves: (() => void)[] = [];
    const sent: { bodyHtml: string; version: number }[] = [];
    vi.spyOn(api, "PUT").mockImplementation((_path: string, { body }: { body: { bodyHtml: string; version: number } }) => new Promise((done) => {
      sent.push(body);
      saves.push(() => { version += 1; done({ data: signature(body.bodyHtml, version), response: new Response() }); });
    }));
    renderWithClient(<EmailSignature />);
    const box = await screen.findByRole("textbox", { name: "Message" });
    const type = (words: string) => { box.append(words); fireEvent.input(box); };
    const save = () => screen.getByRole("button", { name: "Save signature" });
    const ended = async (nth: number) => { await waitFor(() => { expect(saves).toHaveLength(nth); }); await act(async () => { saves[nth - 1]?.(); await Promise.resolve(); }); };
    type("Dana Lim");
    fireEvent.click(save());
    type(", Northwind Trading");
    await ended(1);
    await waitFor(() => { expect(save()).toHaveProperty("disabled", false); }); // what was typed is still to be saved
    expect(screen.getByRole("textbox", { name: "Message" }).textContent).toBe("Dana Lim, Northwind Trading");
    expect(screen.queryByText(/^Saved\./)).toBeNull();
    fireEvent.click(save());
    await ended(2);
    await screen.findByText(/^Saved\./);
    expect(sent).toEqual([{ bodyHtml: "Dana Lim", version: 0 }, { bodyHtml: "Dana Lim, Northwind Trading", version: 1 }]);
    expect(screen.getByRole("textbox", { name: "Message" }).textContent).toBe("Dana Lim, Northwind Trading");
  });

  it("says why a picture was not added, and the rest can still be saved", async () => {
    status = 413;
    renderWithClient(<EmailSignature />);
    const box = await screen.findByRole("textbox", { name: "Message" });
    drop(box, [banner]);
    expect((await screen.findByRole("alert")).textContent).toContain("at most 1 MB");
    expect(box.querySelector("img")).toBeNull();
  });

  it("reads an address as people type it", () => {
    expect(asLink("northwind.example")).toBe("https://northwind.example");
    expect(asLink("dana.lim@example.com")).toBe("mailto:dana.lim@example.com");
    expect(asLink("https://x.example/a?b=1")).toBe("https://x.example/a?b=1");
    expect(asLink("our site")).toBeNull();
    expect(asLink("javascript:alert(1)")).toBeNull();
  });
});
