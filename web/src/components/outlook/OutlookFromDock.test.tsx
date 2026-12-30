// An email opened from the docked mail (1.302.0): docked in its place, and what
// was written in it is kept in Outlook's Drafts when the dock goes.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, ok, renderWithClient } from "../../test-utils";
import { allowDialogs } from "../whatsAppTestApi";
import { OutlookATSComposer } from "./OutlookATSComposer";
import { useWhenGone } from "./OutlookDialog";
import { OutlookDraftEditor } from "./OutlookDraftEditor";

const SCREEN = window.innerWidth;
beforeAll(() => { allowDialogs(); });
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); window.innerWidth = SCREEN; });

const reply: Schemas["OutlookDraft"] = {
  messageId: "omg_re", version: "v1", subject: "Re: Interview", body: "Tuesday?", bodyHtml: "<p>Tuesday?</p>", to: ["mei.tan@northwind.test"], cc: [], bcc: [],
  hasAttachments: false, bodyTruncated: false, schedule: null, scheduleNeedsReview: false, webUrl: null,
};
type Call = { body?: Record<string, unknown>; params?: { path?: { messageId?: string } } };

/** Outlook's answers; what is asked of it, by kind. */
function outlook(opened = reply) {
  const drafts = { read: 0, made: [] as unknown[], changed: [] as unknown[] };
  const answer = { make: () => Promise.resolve(ok({ ...reply, messageId: "omg_new", subject: "Hello", bodyHtml: "" })), change: () => Promise.resolve(ok({ ...opened, version: "v2" })) };
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/outlook/drafts/{messageId}") { drafts.read++; return Promise.resolve(ok(opened)); }
    if (path === "/v1/mailbox") return Promise.resolve(ok({ connected: true, provider: "microsoft", address: "farah@example.test" }));
    return Promise.resolve(ok({ items: [], fields: [], more: false }));
  }) as never);
  vi.spyOn(api, "POST").mockImplementation(((path: string, call: Call) => {
    if (path === "/v1/outlook/drafts") { drafts.made.push(call.body); return answer.make(); }
    return Promise.resolve(ok({ subject: "", bodyHtml: "", missing: [], fieldValues: {} }));
  }) as never);
  vi.spyOn(api, "PATCH").mockImplementation(((_: string, call: Call) => { drafts.changed.push({ id: call.params?.path?.messageId, ...call.body }); return answer.change(); }) as never);
  return { drafts, answer };
}
/** Long enough for anything still to be sent to have been. */
const settled = () => new Promise((resolve) => { setTimeout(resolve, 30); });
const write = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };
const editor = (id: string | null, onClose = vi.fn(), inDock = true) => <OutlookDraftEditor inDock={inDock} id={id} onClose={onClose} />;

describe("what is written when the dock goes", () => {
  it("is kept once in Drafts, with the addresses that are whole", async () => {
    const { drafts } = outlook();
    renderWithClient(editor(null));
    write("To", "mei.tan@northwind.test, dana@");
    write("Subject", "Two profiles");
    await settled();
    expect(drafts.made, "nothing while it is open").toEqual([]);
    cleanup(); // the dock closed, or the calendar docked instead
    await waitFor(() => { expect(drafts.made).toHaveLength(1); });
    expect(drafts.made[0]).toMatchObject({ to: ["mei.tan@northwind.test"], cc: [], bcc: [], subject: "Two profiles" });
    await settled();
    expect(drafts.made).toHaveLength(1);
  });

  it("goes in its own draft, a reply's say, or in a new one where Outlook does not let that change any more", async () => {
    const { drafts, answer } = outlook();
    const leave = async () => {
      renderWithClient(editor("omg_re"));
      await screen.findByRole("textbox", { name: "Message" });
      write("Subject", "Re: Interview on Tuesday");
      cleanup();
      await settled();
    };
    await leave();
    expect(drafts).toMatchObject({ made: [], changed: [{ id: "omg_re", version: "v1", subject: "Re: Interview on Tuesday" }] });
    answer.change = () => Promise.resolve(failure("OUTLOOK_DRAFT_CHANGED", "Outlook changed this draft.", undefined, 409));
    await leave();
    expect(drafts.changed).toHaveLength(2);
    expect(drafts.made).toEqual([{ to: ["mei.tan@northwind.test"], cc: [], bcc: [], subject: "Re: Interview on Tuesday", bodyHtml: "<p>Tuesday?</p>" }]);
  });

  it("is not written to a new draft when only Outlook has the whole message", async () => {
    const { drafts, answer } = outlook({ ...reply, bodyTruncated: true });
    answer.change = () => Promise.resolve(failure("OUTLOOK_DRAFT_CHANGED", "Outlook changed this draft.", undefined, 409));
    renderWithClient(editor("omg_re"));
    await screen.findByText("Edit the full message in Outlook.");
    write("Subject", "Re: Interview on Tuesday");
    cleanup();
    await settled();
    expect(drafts.changed).toHaveLength(1);
    expect(drafts.made, "cut short here").toEqual([]);
  });

  it("comes back in the next new message when HyPlug or Outlook could not be reached", async () => {
    const { drafts, answer } = outlook();
    const made = answer.make;
    const lost = () => Promise.reject(new TypeError("Failed to fetch"));
    const before = () => screen.queryByText(/Your email from before, not sent yet/);
    answer.make = lost;
    renderWithClient(editor(null));
    write("To", "mei.tan@northwind.test, dana@");
    write("Subject", "Two profiles");
    cleanup();
    await settled();

    renderWithClient(editor(null));
    expect(before()).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("Two profiles");
    expect(screen.getByLabelText<HTMLInputElement>("To").value, "as it was typed").toBe("mei.tan@northwind.test, dana@");
    answer.make = made;
    drafts.made.length = 0;
    cleanup(); // the dock goes once more, and now it can be saved
    await waitFor(() => { expect(drafts.made).toMatchObject([{ to: ["mei.tan@northwind.test"], subject: "Two profiles" }]); });
    await settled();
    renderWithClient(editor(null));
    expect(before(), "in Drafts now").toBeNull();
    cleanup();

    // A reply's changes too, as a new message; and one thrown away is gone.
    answer.change = lost;
    answer.make = lost;
    renderWithClient(editor("omg_re"));
    await screen.findByRole("textbox", { name: "Message" });
    write("Subject", "Re: Interview on Tuesday");
    cleanup();
    await settled();
    renderWithClient(editor(null));
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("Re: Interview on Tuesday");
    fireEvent.click(screen.getByRole("button", { name: "Discard it" }));
    expect(before()).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("");
    cleanup();
    renderWithClient(editor(null));
    expect(before()).toBeNull();
  });

  it("is forgotten once emptied by hand, and never by another message", async () => {
    const { answer } = outlook();
    const made = answer.make;
    const before = () => screen.queryByText(/Your email from before, not sent yet/);
    let fail: (why: Error) => void = () => undefined;
    answer.make = () => new Promise((_, no) => { fail = no; });
    renderWithClient(editor(null));
    write("To", "mei.tan@northwind.test");
    write("Subject", "Two profiles");
    cleanup();
    await settled();
    // Another one is begun while the first is still on its way, and saved once that has failed.
    renderWithClient(editor(null));
    expect(before()).toBeNull();
    fail(new TypeError("Failed to fetch"));
    await settled();
    answer.make = made;
    write("Subject", "Another");
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Saved in Outlook Drafts.");
    cleanup();
    renderWithClient(editor(null));
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("Two profiles");
    write("To", "");
    write("Subject", "");
    cleanup();
    await settled();
    renderWithClient(editor(null));
    expect(before()).toBeNull();
  });

  it("is nothing when nothing was written, nor once it was closed, sent or thrown away", async () => {
    const { drafts } = outlook();
    renderWithClient(editor(null));
    cleanup();
    renderWithClient(editor("omg_re"));
    await screen.findByRole("textbox", { name: "Message" });
    cleanup();
    await settled();
    expect(drafts).toMatchObject({ made: [], changed: [] });

    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ id: "oms_1" }));
    vi.spyOn(api, "DELETE").mockResolvedValue(ok({}));
    vi.stubGlobal("confirm", () => true);
    for (const [press, change] of [["Close", 1], ["Send now", 0], ["Discard draft", 0]] as const) {
      drafts.changed.length = 0;
      const onClose = vi.fn();
      renderWithClient(editor("omg_re", onClose));
      await screen.findByRole("textbox", { name: "Message" });
      write("Subject", "Re: Interview on Tuesday");
      fireEvent.click(screen.getAllByRole("button", { name: press })[0] as HTMLElement);
      await waitFor(() => { expect(onClose, press).toHaveBeenCalledOnce(); });
      cleanup();
      await settled();
      expect(drafts.changed, press).toHaveLength(change); // Close itself keeps it, once
      expect(drafts.made, press).toEqual([]);
    }
    expect(put).toHaveBeenCalledOnce();
  });

  it("waits for a file still going up, so all of it is in the one draft", async () => {
    const { drafts, answer } = outlook();
    let made: () => void = () => undefined;
    answer.make = () => new Promise((resolve) => { made = () => { resolve(ok({ ...reply, messageId: "omg_new", version: "made", to: [], subject: "Two profiles", bodyHtml: "" })); }; });
    const upload = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ ...reply, messageId: "omg_new", version: "filed", to: [], subject: "Two profiles", bodyHtml: "", hasAttachments: true }))));
    vi.stubGlobal("fetch", upload);
    renderWithClient(editor(null));
    write("Subject", "Two profiles");
    const form = screen.getByLabelText("Subject").closest("form") as HTMLFormElement;
    fireEvent.drop(form, { dataTransfer: { types: ["Files"], files: [new File(["a"], "CV.pdf", { type: "application/pdf" })] } });
    await waitFor(() => { expect(drafts.made).toHaveLength(1); });
    cleanup();
    await settled();
    expect(drafts.made, "not a second one meanwhile").toHaveLength(1);
    made();
    await waitFor(() => { expect(upload).toHaveBeenCalledOnce(); });
    await settled();
    expect(drafts).toMatchObject({ made: [{ subject: "Two profiles" }], changed: [] });
  });

  it("is there when the draft is opened again at once, on the mail's full page say", async () => {
    const { drafts, answer } = outlook();
    let kept: () => void = () => undefined;
    answer.change = () => new Promise((resolve) => { kept = () => { resolve(ok({ ...reply, version: "v2" })); }; });
    renderWithClient(editor("omg_re"));
    await screen.findByRole("textbox", { name: "Message" });
    write("Subject", "Re: Interview on Tuesday");
    cleanup();
    renderWithClient(editor("omg_re", undefined, false));
    await settled();
    expect(drafts.changed).toHaveLength(1);
    expect(drafts.read, "read only once its last words are in it").toBe(1);
    kept();
    expect(await screen.findByRole("textbox", { name: "Message" })).toBeTruthy();
    expect(drafts.read).toBe(2);
  });

  it("is kept from Write with HyPlug too, and not once it was sent or closed", async () => {
    const { drafts } = outlook();
    const composer = (onClose = vi.fn()) => <OutlookATSComposer inDock permissions={["emails:send"]} profile={{ contactId: "cont_1" }} onClose={onClose} />;
    renderWithClient(composer());
    expect(screen.getByRole("dialog", { name: "Write with HyPlug" }).className).toContain("docked");
    write("Subject", "Two profiles");
    cleanup();
    await waitFor(() => { expect(drafts.made).toHaveLength(1); });
    expect(drafts.made[0]).toMatchObject({ subject: "Two profiles" });
    const onClose = vi.fn();
    renderWithClient(composer(onClose));
    write("Subject", "Three profiles");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => { expect(onClose).toHaveBeenCalledOnce(); });
    cleanup();
    await settled();
    expect(drafts.made, "by its Close alone").toHaveLength(2);
  });

  it("is left to the mail's full page, which keeps it itself, when written there", async () => {
    const { drafts } = outlook();
    renderWithClient(editor(null, undefined, false));
    write("Subject", "Two profiles");
    cleanup();
    await settled();
    expect(drafts.made).toEqual([]);
  });

  it("runs once the window is gone, not when React tries its effects out", async () => {
    const keep = vi.fn();
    const Window = () => { useWhenGone(keep); return null; };
    render(<StrictMode><Window /></StrictMode>);
    await settled();
    expect(keep).not.toHaveBeenCalled();
    cleanup();
    await settled();
    expect(keep).toHaveBeenCalledOnce();
  });
});

describe("the window of an email opened from the docked mail", () => {
  it("is docked whatever was chosen on the mail's full page, and large for one message when asked", async () => {
    outlook();
    const chosen = "hiringplug.outlook.docked";
    const modal = vi.spyOn(HTMLDialogElement.prototype, "showModal"), beside = vi.spyOn(HTMLDialogElement.prototype, "show");
    renderWithClient(editor("omg_re"));
    const dock = await screen.findByRole("button", { name: "Dock right" });
    expect(dock.getAttribute("aria-pressed")).toBe("true");
    expect([screen.getByRole("dialog").className.includes("docked"), beside.mock.calls.length, modal.mock.calls.length], "the page beside it stays usable").toEqual([true, 1, 0]);
    localStorage.setItem(chosen, "1");
    fireEvent.click(dock);
    expect([screen.getByRole("dialog").className.includes("docked"), modal.mock.calls.length]).toEqual([false, 1]);
    expect(localStorage.getItem(chosen), "the full page's choice is its own").toBe("1");
    localStorage.clear();
    cleanup();
    renderWithClient(editor(null));
    expect(screen.getByRole("dialog").className, "the next one is docked again").toContain("docked");
    cleanup();
    renderWithClient(editor(null, undefined, false));
    expect(screen.getByRole("dialog").className).not.toContain("docked");
  });

  it("covers the dock, never narrower, wider when dragged, and leaves the page beside it its room", () => {
    outlook();
    const width = (screenWidth: number, dragged?: number) => {
      cleanup();
      localStorage.clear();
      if (dragged) localStorage.setItem("hiringplug.outlook.inDockWidth", String(dragged));
      window.innerWidth = screenWidth;
      renderWithClient(editor(null));
      expect(document.documentElement.style.getPropertyValue("--outlook-docked"), "the page makes room for it").toBe(screen.getByRole("dialog").style.width);
      return screen.getByRole("dialog").style.width;
    };
    // As wide as the dock is in styles.css: 36% of the screen, 380 to 620px; 390px at most over a narrow one.
    expect([width(1920), width(1280), width(1052), width(1050), width(360)]).toEqual(["620px", "461px", "380px", "390px", "360px"]);
    expect([width(1280, 700), width(1280, 330), width(1280, 1500), width(1000, 1500), width(360, 700)]).toEqual(["700px", "461px", "920px", "640px", "360px"]);
    // As narrow as the dock, its buttons are smaller, so that each row of them stays one row (outlook-workspace.css).
    const snug = (screenWidth: number, dragged?: number) => { width(screenWidth, dragged); return screen.getByRole("dialog").classList.contains("snug"); };
    expect([snug(1280), snug(360), snug(1920), snug(1280, 700)]).toEqual([true, true, false, false]);
    localStorage.setItem("hiringplug.outlook.dockedWidth", "900");
    fireEvent.keyDown(screen.getByRole("separator", { name: "Editor width" }), { key: "ArrowLeft" });
    expect(localStorage.getItem("hiringplug.outlook.dockedWidth"), "the full page's width is its own").toBe("900");
  });
});
