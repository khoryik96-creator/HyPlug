import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { careersRoute, careersUrl } from "../careersRoute";
import { Careers } from "./Careers";

// jsdom has no scrollIntoView; a test that adds one takes it away again.
const scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "#/"); // a test that moves the address never leaves it moved
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  if (scrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

const ad = {
  id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w7", title: "Senior Accountant", location: "Kuala Lumpur", workType: "full_time" as const,
  country: null, workArrangement: null, salaryText: "RM 8,000", description: "Join us.\n- Month-end close", closesOn: null,
  publishedAt: "2026-11-01T00:00:00Z",
};
const page = () => vi.spyOn(api, "GET").mockResolvedValue(ok({ companyName: "Contoh Berhad", ads: [ad] }));

describe("careers page", () => {
  it("lists open jobs as cards: the place, type and pay as chips, a preview and when it was posted", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-04T09:00:00Z"));
    page();
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: undefined, via: undefined }} pathStyle={false} />);
    const link = await screen.findByRole("link", { name: "Senior Accountant" });
    expect(link.getAttribute("href")).toBe(`#/careers/contoh-berhad/${ad.id}`);
    expect(screen.getByRole("heading", { name: "1 open job" })).toBeTruthy();
    const card = link.closest("li");
    if (!card) throw new Error("no card");
    expect(within(card).getAllByRole("listitem").map((c) => c.textContent)).toEqual(["Kuala Lumpur", "Full time", "RM 8,000"]);
    expect(within(card).getByText("Join us.")).toBeTruthy();
    expect(within(card).getByText("Posted 3 days ago")).toBeTruthy();
    expect(within(card).getByText("New")).toBeTruthy(); // posted this week
  });

  it("names the browser tab after the company's careers page, not HyPlug (1.181.0)", async () => {
    page();
    document.title = "HyPlug";
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: undefined, via: undefined }} pathStyle={false} />);
    await screen.findByRole("link", { name: "Contoh Berhad" });
    expect(document.title).toBe("Careers · Contoh Berhad");
  });

  it("names the browser tab after the job on a job's page, and the careers page again back on the list (1.181.0)", async () => {
    page();
    document.title = "HyPlug";
    const list = { slug: "contoh-berhad", adId: undefined, via: undefined };
    const { rerender } = renderWithClient(<Careers route={list} pathStyle={false} />);
    await screen.findByRole("link", { name: "Contoh Berhad" });
    rerender(<Careers route={{ ...list, adId: ad.id }} pathStyle={false} />);
    await screen.findByRole("heading", { name: "Senior Accountant" });
    expect(document.title).toBe("Senior Accountant · Contoh Berhad");
    rerender(<Careers route={list} pathStyle={false} />);
    await waitFor(() => { expect(document.title).toBe("Careers · Contoh Berhad"); });
  });

  it("names the browser tab after the careers page on a job no longer open, not HyPlug (1.182.2)", async () => {
    page();
    document.title = "HyPlug";
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: "ad_01jbz6w0m0k8q9x2r3s4t5gone", via: undefined }} pathStyle={false} />);
    await screen.findByText(/This job is no longer open/);
    expect(document.title).toBe("Careers · Contoh Berhad");
  });

  it("moves an address the page had before to the one it has now, in the address bar (1.181.0)", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ companyName: "Contoh Berhad", slug: "contoh-berhad", ads: [ad] }));
    window.history.replaceState(null, "", "#/careers/contoh-trial?via=indeed");
    renderWithClient(<Careers route={{ slug: "contoh-trial", adId: undefined, via: "indeed" }} pathStyle={false} />);
    await screen.findByRole("link", { name: "Contoh Berhad" });
    await waitFor(() => { expect(window.location.hash).toBe("#/careers/contoh-berhad?via=indeed"); });
    expect(screen.getByRole("link", { name: ad.title }).getAttribute("href"), "a job's link at the address now (1.182.1)")
      .toBe(`#/careers/contoh-berhad/${ad.id}?via=indeed`);
  });

  it("finds jobs by words, place and type", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ companyName: "Contoh Berhad", ads: [
      ad,
      { ...ad, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w8", title: "Database Administrator", location: "Cyberjaya", country: "MY", workArrangement: "remote" as const, description: "Tech stack: Sybase ASE, T-SQL" },
      { ...ad, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w9", title: "SAP FICO Consultant", workType: "contract" as const, description: "An S/4HANA rollout." },
    ] }));
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: undefined, via: undefined }} pathStyle={false} />);
    await screen.findByRole("heading", { name: "3 open jobs" });
    const titles = () => screen.queryAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    fireEvent.change(screen.getByLabelText("Search jobs"), { target: { value: "sybase" } }); // a skill in the ad's text
    expect(titles()).toEqual(["Database Administrator"]);
    fireEvent.change(screen.getByLabelText("Search jobs"), { target: { value: "remote" } }); // the way of working on its chip
    expect(titles()).toEqual(["Database Administrator"]);
    fireEvent.change(screen.getByLabelText("Search jobs"), { target: { value: "malaysia" } }); // the country of a job that names its town
    expect(titles()).toEqual(["Database Administrator"]);
    fireEvent.change(screen.getByLabelText("Search jobs"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Place"), { target: { value: "Kuala Lumpur" } });
    expect(titles()).toEqual(["Senior Accountant", "SAP FICO Consultant"]);
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "contract" } });
    expect(titles()).toEqual(["SAP FICO Consultant"]);
    fireEvent.change(screen.getByLabelText("Search jobs"), { target: { value: "nurse" } });
    expect(screen.getByText(/No job matches/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all jobs" }));
    expect(titles()).toHaveLength(3);
  });

  it("drops a filter whose choice leaves the list, so no hidden filter hides jobs", async () => {
    const cyberjaya = { ...ad, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w8", title: "Database Administrator", location: "Cyberjaya" };
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ companyName: "Contoh Berhad", ads: [ad, cyberjaya] }));
    const { client } = renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: undefined, via: undefined }} pathStyle={false} />);
    await screen.findByRole("heading", { name: "2 open jobs" });
    fireEvent.change(screen.getByLabelText("Place"), { target: { value: "Cyberjaya" } });
    expect(screen.queryAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Database Administrator"]);
    // The Cyberjaya job closes and another opens in Kuala Lumpur: one place left, so no Place filter.
    get.mockResolvedValue(ok({ companyName: "Contoh Berhad", ads: [ad, { ...ad, id: "ad_01jbz6w0m0k8q9x2r3s4t5v6w9", title: "SAP FICO Consultant" }] }));
    await client.refetchQueries({ queryKey: ["careers", "contoh-berhad"] });
    await screen.findByRole("link", { name: "SAP FICO Consultant" });
    expect(screen.queryByLabelText("Place")).toBeNull();
    expect(screen.queryAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Senior Accountant", "SAP FICO Consultant"]);
  });

  it("shows an ad as boxes, every one open: the facts on top, the skills, then a box per heading", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ companyName: "Contoh Berhad", ads: [{
      ...ad, country: "MY", workArrangement: "hybrid" as const, closesOn: "2026-12-31",
      description: "About our client\nA regional bank.\n\nTech stack: SAP FI, SAP CO\n\nWhat you will do\n• Run month-end close\n• Lead audits\n• Coach two juniors",
    }] }));
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: ad.id, via: undefined }} pathStyle={false} />);
    await screen.findByRole("heading", { name: "Senior Accountant" });
    const facts = [...document.querySelectorAll(".careers-facts div")].map((d) => `${d.querySelector("dt")?.textContent ?? ""}: ${d.querySelector("dd")?.textContent ?? ""}`);
    expect(facts.slice(0, 4)).toEqual(["Where: Kuala Lumpur, Malaysia", "Type: Full time", "Work: Hybrid", "Pay: RM 8,000"]);
    expect(facts.at(-1)).toBe("Apply by: 31 Dec 2026");
    expect(within(screen.getByRole("region", { name: "Skills and tools" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["SAP FI", "SAP CO"]);
    expect(within(screen.getByRole("region", { name: "About our client" })).getByText("A regional bank.")).toBeTruthy();
    const work = screen.getByRole("region", { name: "What you will do" });
    expect(within(work).getByRole("heading").textContent).toBe("What you will do 3 points");
    expect(within(work).getAllByRole("listitem")).toHaveLength(3);
    expect(document.querySelector("details")).toBeNull(); // nothing folds away
  });

  it("takes the visitor to the form with Apply now, and puts the button away once they have applied", async () => {
    page();
    const scrolled = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: scrolled });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ received: true }), { status: 202 })));
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: ad.id, via: undefined }} pathStyle={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Apply now" }));
    expect(scrolled).toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText("First name"));
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Nur" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "nur@example.com" } });
    fireEvent.change(screen.getByLabelText("CV (PDF, Word, text or a photo)"), { target: { files: [new File(["%PDF"], "cv.pdf")] } });
    fireEvent.click(screen.getByLabelText(/I agree/));
    fireEvent.click(screen.getByRole("button", { name: "Send application" }));
    await screen.findByRole("status");
    expect(screen.queryByRole("button", { name: "Apply now" })).toBeNull();
  });

  it("sends the application with the CV, consent and the empty robot trap, then thanks", async () => {
    page();
    const send = vi.fn().mockResolvedValue(new Response(JSON.stringify({ received: true }), { status: 202 }));
    vi.stubGlobal("fetch", send);
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: ad.id, via: undefined }} pathStyle={false} />);
    await screen.findByRole("heading", { name: "Senior Accountant" });
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Nur" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "nur@example.com" } });
    const submit = screen.getByRole<HTMLButtonElement>("button", { name: "Send application" });
    fireEvent.click(submit); // a CV and consent first
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>(/I agree that Contoh Berhad keeps my details/).validity.valueMissing).toBe(true);
    fireEvent.change(screen.getByLabelText("CV (PDF, Word, text or a photo)"), { target: { files: [new File(["%PDF"], "cv.pdf")] } });
    fireEvent.click(screen.getByLabelText(/I agree that Contoh Berhad keeps my details/));
    fireEvent.click(submit);
    expect(await screen.findByRole("status")).toBeTruthy();
    const [url, init] = send.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/v1/public/careers/contoh-berhad/ads/${ad.id}/applications`);
    const body = init.body as FormData;
    expect([body.get("firstName"), body.get("email"), body.get("consent"), body.get("website")]).toEqual(["Nur", "nur@example.com", "yes", ""]);
    expect((body.get("file") as File).name).toBe("cv.pdf");
    expect(new Headers(init.headers).get("Authorization")).toBeNull(); // never the staff token
  });

  it("shows what to fix when the form is refused", async () => {
    page();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: "VALIDATION_FAILED", message: "Some fields are invalid.", requestId: "req_1", details: { fields: [{ field: "email", message: "is not a valid email address" }] } },
    }), { status: 400 })));
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: ad.id, via: undefined }} pathStyle={false} />);
    await screen.findByRole("heading", { name: "Senior Accountant" });
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Nur" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "nur@localhost" } });
    fireEvent.change(screen.getByLabelText("CV (PDF, Word, text or a photo)"), { target: { files: [new File(["%PDF"], "cv.pdf")] } });
    fireEvent.click(screen.getByLabelText(/I agree/));
    fireEvent.click(screen.getByRole("button", { name: "Send application" }));
    await waitFor(() => { expect(screen.getByText("email: is not a valid email address")).toBeTruthy(); });
  });

  it("says when a job is no longer open", async () => {
    page();
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: "ad_01jbz6w0m0k8q9x2r3s4t5zzzz", via: undefined }} pathStyle={false} />);
    expect(await screen.findByText(/This job is no longer open/)).toBeTruthy();
  });
});

describe("job board links", () => {
  it("reads the page, the ad and the board from real and # addresses", () => {
    expect(careersRoute({ pathname: "/careers/contoh-berhad/ad_01jbz6w0m0k8q9x2r3s4t5v6w7", search: "?via=linkedin", hash: "" }))
      .toEqual({ slug: "contoh-berhad", adId: "ad_01jbz6w0m0k8q9x2r3s4t5v6w7", via: "linkedin" });
    expect(careersRoute({ pathname: "/", search: "", hash: "#/careers/contoh-berhad?via=jobstreet" }))
      .toEqual({ slug: "contoh-berhad", adId: undefined, via: "jobstreet" });
    expect(careersRoute({ pathname: "/", search: "", hash: "#/candidates" })).toBeNull();
    expect(careersUrl("https://hire.example", "contoh-berhad", ad.id, "indeed"))
      .toBe(`https://hire.example/careers/contoh-berhad/${ad.id}?via=indeed`);
  });

  it("keeps the board while browsing and sends it with the application", async () => {
    page();
    const send = vi.fn().mockResolvedValue(new Response(JSON.stringify({ received: true }), { status: 202 }));
    vi.stubGlobal("fetch", send);
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: ad.id, via: "linkedin" }} pathStyle />);
    expect((await screen.findByRole("link", { name: "← All jobs" })).getAttribute("href")).toBe("/careers/contoh-berhad?via=linkedin");
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Nur" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "nur@example.com" } });
    fireEvent.change(screen.getByLabelText("CV (PDF, Word, text or a photo)"), { target: { files: [new File(["%PDF"], "cv.pdf")] } });
    fireEvent.click(screen.getByLabelText(/I agree/));
    fireEvent.click(screen.getByRole("button", { name: "Send application" }));
    await screen.findByRole("status");
    expect(((send.mock.calls[0] as [string, RequestInit])[1].body as FormData).get("via")).toBe("linkedin");
  });

  it("describes the ad for Google for Jobs while it is shown", async () => {
    page();
    renderWithClient(<Careers route={{ slug: "contoh-berhad", adId: ad.id, via: undefined }} pathStyle />);
    await screen.findByRole("heading", { name: "Senior Accountant" });
    const script = document.head.querySelector('script[type="application/ld+json"]');
    expect(JSON.parse(script?.textContent ?? "{}")).toMatchObject({
      "@type": "JobPosting", title: "Senior Accountant", employmentType: "FULL_TIME", datePosted: "2026-11-01",
      hiringOrganization: { name: "Contoh Berhad" },
    });
    cleanup(); // the visitor leaves the ad
    expect(document.head.querySelector('script[type="application/ld+json"]')).toBeNull();
  });
});
