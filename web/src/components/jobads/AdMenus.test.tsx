import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as files from "../../api/files";
import { EditMenu, exportName, MoreMenu, PublishMenu, ShareMenu } from "./AdMenus";
import { type Ad, adStage, type Rewrite, type Shown } from "./adState";
import { AD, LIVE, rewrite } from "./adTestKit";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const open = (name: string | RegExp) => { fireEvent.click(screen.getByRole("button", { name })); };
const choices = () => screen.getAllByRole("menuitem").map((m) => m.querySelector("strong")?.textContent ?? m.textContent);
const choose = (name: RegExp) => { fireEvent.click(screen.getByRole("menuitem", { name })); };

describe("Publish", () => {
  const publish = (ad: Ad, latest?: Rewrite, busy = false) => {
    const onChange = vi.fn(), onEditDate = vi.fn();
    render(<PublishMenu ad={ad} stage={adStage(ad, latest, Date.now())} busy={busy} onChange={onChange} onEditDate={onEditDate} />);
    return { onChange, onEditDate };
  };

  it("asks whether the blind ad or the original one goes up", () => {
    const { onChange } = publish(AD);
    open("Publish");
    expect(choices()).toEqual(["Publish the blind ad", "Publish the original ad", "Close the ad"]);
    expect(screen.getByRole("menuitem", { name: /Publish the original ad/ }).textContent).toContain("names the client");
    choose(/Publish the blind ad/);
    expect(onChange).toHaveBeenLastCalledWith({ status: "published", publishBlind: true });
    expect(screen.queryByRole("menu"), "chosen: shut").toBeNull();
    open("Publish");
    choose(/Publish the original ad/);
    expect(onChange).toHaveBeenLastCalledWith({ status: "published", publishBlind: false });
    open("Publish");
    choose(/Close the ad/);
    expect(onChange).toHaveBeenLastCalledWith({ status: "closed" });
  });

  it("once live, changes what candidates see, takes it down or closes it", () => {
    const { onChange } = publish(LIVE);
    open("On your careers page");
    expect(choices()).toEqual(["The blind ad", "The original ad", "Take it down", "Close the ad"]);
    expect(screen.getByRole("menuitem", { name: /The blind ad/ }).textContent).toContain("shown now");
    expect(screen.getByRole("menuitem", { name: /The original ad/ }).textContent).not.toContain("shown now");
    choose(/The blind ad/);
    expect(onChange, "it is what they see already").not.toHaveBeenCalled();
    open("On your careers page");
    choose(/The original ad/);
    expect(onChange).toHaveBeenLastCalledWith({ publishBlind: false });
    open("On your careers page");
    choose(/Take it down/);
    expect(onChange).toHaveBeenLastCalledWith({ status: "draft" });
  });

  it("puts a closed ad up again, and has nothing to close", () => {
    const { onChange } = publish({ ...AD, status: "closed" });
    open("Publish again");
    expect(choices()).toEqual(["Publish the blind ad", "Publish the original ad"]);
    choose(/Publish the blind ad/);
    expect(onChange).toHaveBeenLastCalledWith({ status: "published", publishBlind: true });
  });

  it("offers a new date first once the closing date passed", () => {
    const { onEditDate, onChange } = publish({ ...LIVE, closesOn: "2020-01-31" });
    open("Closing date passed");
    expect(choices()[0]).toBe("Change the closing date");
    expect(screen.getByRole("menuitem", { name: /The blind ad/ }).textContent, "nobody sees it now").not.toContain("shown now");
    choose(/Change the closing date/);
    expect(onEditDate).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("lets a person put it up without waiting for the AI", () => {
    const { onChange } = publish(AD, rewrite({ status: "queued", publish: true, finishedAt: null }));
    open("Goes live by itself");
    expect(screen.getByRole("menu").textContent).toContain("Without waiting for the AI");
    choose(/Publish the blind ad/);
    expect(onChange).toHaveBeenLastCalledWith({ status: "published", publishBlind: true });
  });

  it("waits while a change is saved", () => {
    publish(AD, undefined, true);
    open("Publish");
    expect(screen.getAllByRole<HTMLButtonElement>("menuitem").every((m) => m.disabled)).toBe(true);
  });
});

describe("Edit", () => {
  it("asks for the blind ad or the original one", () => {
    const onEdit = vi.fn();
    render(<EditMenu ad={AD} shown="blind" writing={false} onEdit={onEdit} />);
    open("Edit");
    choose(/Edit the blind ad/);
    expect(onEdit).toHaveBeenLastCalledWith("blind");
    open("Edit");
    choose(/Edit the original ad/);
    expect(onEdit).toHaveBeenLastCalledWith("original");
  });

  it("keeps the blind ad shut while the AI is writing it", () => {
    render(<EditMenu ad={AD} shown="blind" writing onEdit={vi.fn()} />);
    open("Edit");
    const blind = screen.getByRole<HTMLButtonElement>("menuitem", { name: /Edit the blind ad/ });
    expect(blind.disabled).toBe(true);
    expect(blind.textContent).toContain("Once the AI has written it");
    expect(screen.getByRole<HTMLButtonElement>("menuitem", { name: /Edit the original ad/ }).disabled).toBe(false);
  });
});

describe("Share", () => {
  const link = `${window.location.origin}/careers/demo-company`;
  const share = (live: boolean) => {
    const onFailed = vi.fn();
    render(<ShareMenu ad={live ? LIVE : AD} live={live} slug="demo-company" onFailed={onFailed} />);
    open("Share");
    return onFailed;
  };

  it("copies the ad's link, or the one made for a job board", async () => {
    const copy = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
    share(true);
    expect(screen.getByRole("menuitem", { name: /^Open the ad/ }).getAttribute("href")).toBe(`${link}/${AD.id}`);
    choose(/^Copy the link/);
    expect(copy).toHaveBeenLastCalledWith(`${link}/${AD.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "Link copied" })); // the button says so for a moment
    const boards = screen.getByRole("group", { name: "Copy the link for a job board" });
    expect(within(boards).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["JobStreet", "LinkedIn", "Indeed", "Facebook"]);
    fireEvent.click(within(boards).getByRole("menuitem", { name: "LinkedIn" }));
    expect(copy).toHaveBeenLastCalledWith(`${link}/${AD.id}?via=linkedin`);
    expect(screen.getByRole("status").textContent).toBe("Link copied");
  });

  it("hands over the link itself where it cannot be copied", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("no")) } });
    const onFailed = share(true);
    choose(/^Copy the link/);
    await waitFor(() => { expect(onFailed).toHaveBeenCalledWith(`${link}/${AD.id}`); });
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
  });

  it("has no link of an ad that is not up, but the careers page and its feeds", () => {
    share(false);
    expect(screen.getByRole("menu").textContent).toContain("Publish the ad to share its link");
    expect(screen.getAllByRole("menuitem").map((m) => [m.querySelector("strong")?.textContent, m.getAttribute("href"), m.getAttribute("target")])).toEqual([
      ["Your careers page ↗", link, "_blank"],
      ["Job feed ↗", `${window.location.origin}/v1/public/careers/demo-company/jobs.xml`, "_blank"],
      ["LinkedIn job feed ↗", `${window.location.origin}/v1/public/careers/demo-company/linkedin.xml`, "_blank"],
    ]);
  });
});

describe("the rest, behind the dots", () => {
  const more = (shown: Shown, over: { ad?: Ad; canEdit?: boolean; busy?: boolean } = {}) => {
    const on = { onShow: vi.fn(), onRewrite: vi.fn(), onRemake: vi.fn(), onError: vi.fn() };
    render(<MoreMenu ad={over.ad ?? AD} shown={shown} canEdit={over.canEdit ?? true} busy={over.busy ?? false} {...on} />);
    open("More");
    return on;
  };

  it("shows both versions, then one at a time: the one candidates see", () => {
    const one = more("blind");
    choose(/^Show both/);
    expect(one.onShow).toHaveBeenLastCalledWith("both");
    cleanup();
    const both = more("both", { ad: { ...AD, publishBlind: false } });
    choose(/^One at a time/);
    expect(both.onShow).toHaveBeenLastCalledWith("original");
  });

  it("downloads the version on screen; either while both are", () => {
    const download = vi.spyOn(files, "downloadFrom").mockResolvedValue();
    more("blind");
    fireEvent.click(within(screen.getByRole("group", { name: "Download the blind ad" })).getByRole("menuitem", { name: "PDF" }));
    expect(download).toHaveBeenCalledWith(`/v1/job-ads/${AD.id}/export?version=blind&format=pdf`, "Finance Manager (blind).pdf", "application/pdf");
    expect(screen.queryByRole("menu")).toBeNull();
    cleanup();
    more("both");
    expect(screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Download the blind ad", "Download the original ad"]);
    fireEvent.click(within(screen.getByRole("group", { name: "Download the original ad" })).getByRole("menuitem", { name: "Word" }));
    expect(download).toHaveBeenLastCalledWith(`/v1/job-ads/${AD.id}/export?version=original&format=docx`, "Finance Manager at Northwind.docx", expect.any(String));
  });

  it("says when a download failed", async () => {
    vi.spyOn(files, "downloadFrom").mockRejectedValue(new Error("Not there."));
    const on = more("original");
    fireEvent.click(screen.getByRole("menuitem", { name: "Word" }));
    await waitFor(() => { expect(on.onError).toHaveBeenLastCalledWith(expect.objectContaining({ message: "Not there." })); });
  });

  it("writes the blind ad again; from the original only once it was changed", () => {
    const on = more("blind", { ad: { ...AD, blindEdited: true } });
    choose(/again with AI/);
    open("More");
    choose(/^Make it again from the original/);
    expect([on.onRewrite.mock.calls.length, on.onRemake.mock.calls.length]).toEqual([1, 1]);
    cleanup();
    more("blind");
    expect(choices()).toEqual(["Show both", "Write the blind ad again with AI", "Word", "PDF"]);
    cleanup();
    more("blind", { busy: true });
    expect(screen.getByRole<HTMLButtonElement>("menuitem", { name: /again with AI/ }).disabled, "being written now").toBe(true);
    cleanup();
    more("blind", { ad: { ...AD, blindEdited: true }, canEdit: false });
    expect(choices(), "for who may only look").toEqual(["Show both", "Word", "PDF"]);
  });

  it("names the files as the API does", () => {
    expect(exportName("C++ / Developer", "original", "docx")).toBe("C Developer.docx");
    expect(exportName("Ops Manager at our client", "blind", "pdf")).toBe("Ops Manager at our client (blind).pdf");
  });
});
