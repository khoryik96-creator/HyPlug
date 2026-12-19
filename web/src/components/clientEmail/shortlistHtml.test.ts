import { describe, expect, it } from "vitest";

import type { Schemas } from "../../api/client";
import { blocksHtml, DEFAULT_DETAILS, DETAILS, missingDetails, profilesOf, tableHtml } from "./shortlistHtml";

const chosen = DETAILS.filter((d) => DEFAULT_DETAILS.includes(d.id));
const farid = { name: "Farid Hassan", values: { "[Current title]": "Hub Supervisor", "[Current salary]": "RM 7,500 per month", "[Expected salary]": "RM 9,000 per month", "[Notice period]": "2 months", "[Lives in]": "Klang" } };
const nurul = { name: "Nurul Huda", values: { "[Notice period]": "1 month" } }; // not much on record (or salaries the sender may not see)

describe("candidates in an email to the client", () => {
  it("are a block each: their own values, marked as their fields; what is not on record is a dash", () => {
    const html = blocksHtml([farid, nurul], chosen);
    expect(html).toContain("<b>1. Farid Hassan</b>");
    expect(html).not.toContain("Hub Supervisor");
    expect(html).toContain(`Expected salary: <span data-field="candidate.expectedSalary">RM 9,000 per month</span>`);
    expect(html).toContain("</span><br>Expected salary:");
    expect(html).toContain(`Location: <span data-field="candidate.residence">Klang</span>`);
    expect(html).toContain('data-missing-detail="Current salary"');
    expect(html).toContain('data-missing-detail="Expected salary"');
    expect(missingDetails([farid, nurul], chosen)).toEqual(["Nurul Huda: Current salary, Expected salary, Location"]);
  });

  it("can carry each candidate's email (the owner's \"insert candidate's email also\")", () => {
    const email = DETAILS.filter((d) => d.id === "email");
    expect(email).toEqual([{ id: "email", token: "[Candidate email]", key: "candidate.email", label: "Email" }]);
    const withEmail = { ...farid, values: { ...farid.values, "[Candidate email]": "farid@example.test" } };
    expect(blocksHtml([withEmail, nurul], email)).toContain(`Email: <span data-field="candidate.email">farid@example.test</span>`);
    expect(missingDetails([withEmail, nurul], email)).toEqual(["Nurul Huda: Email"]);
  });

  it("or one table, a row each and a column per detail", () => {
    const html = tableHtml([farid, nurul], chosen);
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect([...doc.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Candidate", "Current salary", "Expected salary", "Notice period", "Location"]);
    const rows = [...doc.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(rows).toEqual([
      ["Farid Hassan", "RM 7,500 per month", "RM 9,000 per month", "2 months", "Klang"],
      ["Nurul Huda", "—", "—", "1 month", "—"],
    ]);
    expect(doc.querySelector("td")?.getAttribute("style")).toContain("border:1px solid");
    // The header's shading as the property the server keeps when the email is saved or sent (not the background shorthand).
    for (const th of doc.querySelectorAll("th")) expect(th.getAttribute("style")).toMatch(/;background-color:#f0edf9$/);
  });

  it("take a Remark: an empty column (or line) to write in, never missing", () => {
    const withRemark = [...chosen, ...DETAILS.filter((d) => d.id === "remark")];
    expect(DETAILS.at(-1)?.label).toBe("Remark");
    const doc = new DOMParser().parseFromString(tableHtml([farid, nurul], withRemark), "text/html");
    expect([...doc.querySelectorAll("th")].map((th) => th.textContent).at(-1)).toBe("Remark");
    const remarks = [...doc.querySelectorAll("tbody tr")].map((tr) => tr.querySelectorAll("td")[5]);
    expect(remarks.map((td) => td?.textContent)).toEqual(["", ""]);
    expect(remarks[0]?.querySelector("br")).not.toBeNull(); // somewhere for the caret
    expect(remarks[0]?.hasAttribute("data-field")).toBe(false);
    expect(blocksHtml([farid], withRemark)).toContain("<br>Remark:&nbsp;</p>");
    expect(missingDetails([farid, nurul], withRemark)).toEqual(["Nurul Huda: Current salary, Expected salary, Location"]);
  });

  it("call the current breakdown the Current/Last Drawn Salary Breakdown (1.228.2)", () => {
    expect(DETAILS.find((d) => d.id === "currentBreakdown")?.label).toBe("Current/Last Drawn Salary Breakdown");
    expect(DETAILS.find((d) => d.id === "currentBreakdown")?.token, "a template's field as before").toBe("[Current salary breakdown]");
  });

  it("never let a name or value write HTML", () => {
    const html = blocksHtml([{ name: "<img src=x onerror=alert(1)>", values: { "[Notice period]": "<b>now</b>" } }], chosen);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;b&gt;now&lt;/b&gt;");
  });

  it("attach the newest formatted profile (as PDF once made) by default, then the others", () => {
    const doc = (id: string, source: Schemas["DocumentSource"], fileName: string, createdAt: string, pdfStatus: Schemas["PdfStatus"] | null = null) =>
      ({ id, source, fileName, createdAt, pdfStatus }) as Schemas["Document"];
    const profiles = profilesOf([
      doc("d1", "original", "Nurul Huda CV.pdf", "2026-11-01T00:00:00Z"),
      doc("d2", "formatted", "Hyppies CV - Nurul Huda.docx", "2026-11-05T00:00:00Z", "ready"),
      doc("d3", "formatted", "Hyppies CV - Nurul Huda (old).docx", "2026-11-02T00:00:00Z", "failed"),
    ]);
    expect(profiles.map((p) => p.label.split(" · ")[0])).toEqual([
      "Hyppies CV - Nurul Huda (PDF)", "Hyppies CV - Nurul Huda.docx (Word)", "Hyppies CV - Nurul Huda (old).docx (Word)", "Original: Nurul Huda CV.pdf",
    ]);
    expect(profiles[0]?.choice).toEqual({ documentId: "d2", asPdf: true });
    expect(profiles.every((p) => p.label.includes("2026"))).toBe(true);
  });

  it("offer a Word CV of the candidate's own as its PDF too, once made, and never a PDF's PDF", () => {
    const word = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const profiles = profilesOf([
      { id: "d1", source: "original", fileName: "Nurul Huda CV.docx", contentType: word, createdAt: "2026-11-01T00:00:00Z", pdfStatus: "ready" },
      { id: "d2", source: "linkedin", fileName: "Profile.pdf", contentType: "application/pdf", createdAt: "2026-11-02T00:00:00Z", pdfStatus: null },
    ] as Schemas["Document"][]);
    expect(profiles.map((p) => p.label.split(" · ")[0])).toEqual(["LinkedIn: Profile.pdf", "Original: Nurul Huda CV.docx", "Original: Nurul Huda CV (PDF)"]);
    expect(profiles[2]?.choice).toEqual({ documentId: "d1", asPdf: true });
  });
});
