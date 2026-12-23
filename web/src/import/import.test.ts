import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, invalidField, ok, sentBody } from "../test-utils";
import { parseCsv, rowsToFix, toCsv, toFixName } from "./csv";
import { autoMap, candidateBody, countryCode, mappingProblems, sourceValue, splitName } from "./mapping";
import { nameKey, runImport } from "./runImport";

afterEach(() => { vi.restoreAllMocks(); });

describe("csv", () => {
  it("reads Excel files: quotes, commas and line breaks inside quotes, BOM, semicolons", () => {
    expect(parseCsv('﻿Name,Notes\r\n"Tan, Wei","said ""hi""\nthen left"\r\n\r\n')).toEqual([
      ["Name", "Notes"],
      ["Tan, Wei", 'said "hi"\nthen left'],
    ]);
    expect(parseCsv("Name;Email\nSiti;siti@example.com\n")).toEqual([["Name", "Email"], ["Siti", "siti@example.com"]]);
  });

  it("writes what it reads", () => {
    const rows = [["a,b", 'say "x"'], ["plain", "two\nlines"]];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe("mapping", () => {
  it("matches common column names", () => {
    expect(autoMap("candidates", ["Full Name", "E-mail", "Mobile Number", "Nationality", "Current Position", "Source", "Shoe size"]))
      .toEqual(["fullName", "email", "phone", "nationality", "currentTitle", "source", ""]);
    expect(autoMap("contacts", ["Company Name", "First Name", "Last Name", "Designation", "Email"]))
      .toEqual(["company", "firstName", "lastName", "title", "email"]);
  });

  it("reads a second email and a second number into the alternates", () => {
    const fields = autoMap("candidates", ["Name", "Email", "Mobile", "Secondary Email", "Alternate Number", "Personal Email"]);
    expect(fields).toEqual(["fullName", "email", "phone", "altEmail", "altPhone", ""]);
    expect(candidateBody({ fullName: "Siti Aminah", altEmail: "siti.home@example.com", altPhone: "+65 9123 4567" }))
      .toMatchObject({ email: null, phone: null, altEmail: "siti.home@example.com", altPhone: "+65 9123 4567" });
  });

  it("reads a LinkedIn column, so a candidate already there by their profile is joined (1.192.0)", () => {
    expect(autoMap("candidates", ["Name", "LinkedIn Profile"])).toEqual(["fullName", "linkedinUrl"]);
    expect(candidateBody({ fullName: "Mei Ling Tan", linkedinUrl: "my.linkedin.com/in/mei-ling-tan/?trk=public" }))
      .toMatchObject({ linkedinUrl: "my.linkedin.com/in/mei-ling-tan/?trk=public" });
    expect(candidateBody({ fullName: "Mei Ling Tan" })).toMatchObject({ linkedinUrl: null });
  });

  it("asks for the columns it needs", () => {
    expect(mappingProblems("candidates", ["email"])).toEqual(["Choose the column with the first name or the full name."]);
    expect(mappingProblems("contacts", ["fullName"])).toEqual(["Choose the column with company name."]);
    expect(mappingProblems("companies", ["name"])).toEqual([]);
  });

  it("tidies values whose meaning is clear", () => {
    expect(countryCode("Malaysia")).toBe("MY");
    expect(countryCode("malaysian")).toBe("MY");
    expect(countryCode("sg")).toBe("SG");
    expect(countryCode("Atlantis")).toBe("Atlantis"); // left for the API to refuse
    for (const [said, code] of [["Saudi", "SA"], ["Saudi Arabian", "SA"], ["KSA", "SA"], ["Emirati", "AE"], ["UAE", "AE"], ["Kuwaiti", "KW"], ["Omani", "OM"],
      ["Egyptian", "EG"], ["Jordanian", "JO"], ["Lebanese", "LB"], ["Turkish", "TR"], ["Turkey", "TR"], ["Türkiye", "TR"], ["South African", "ZA"],
      ["Nigerian", "NG"], ["Kenyan", "KE"], ["UK", "GB"], ["uk", "GB"], ["USA", "US"], ["Viet Nam", "VN"], ["Czech Republic", "CZ"], ["Ivory Coast", "CI"],
      ["Hong Kong", "HK"], ["Macau", "MO"], ["South Korea", "KR"], ["Burma", "MM"]] as const) {
      expect(countryCode(said), said).toBe(code);
    }
    expect(countryCode("Dominican"), "of two countries: left for the person to say").toBe("Dominican");
    expect(sourceValue("Job Street")).toBe("jobstreet");
    expect(sourceValue("Walk-in")).toBe("direct");
    expect(sourceValue("Facebook")).toBe("other");
    expect(splitName("Siti Aisyah binti Ali")).toEqual(["Siti", "Aisyah binti Ali"]);
    expect(candidateBody({ fullName: "Wei Tan", nationality: "Singaporean" })).toMatchObject({ firstName: "Wei", lastName: "Tan", nationality: "SG", email: null });
    expect(nameKey("  Nestlé   MALAYSIA ")).toBe("nestle malaysia");
  });
});

describe("running an import", () => {
  it("reports each row: added, already there (with a link), or what to fix", async () => {
    const post = vi.spyOn(api, "POST")
      .mockResolvedValueOnce(ok({ id: "cand_1" }))
      .mockResolvedValueOnce(failure("CANDIDATE_DUPLICATE_EMAIL", "Another candidate already has this email.", { existingCandidateId: "cand_9" }, 409))
      .mockResolvedValueOnce(invalidField("phone", "is not a valid phone number"));
    const rows = [["Siti", "siti@example.com", ""], ["Siti Again", "siti@example.com", ""], ["Wei", "", "12"]];
    const progress = vi.fn();
    const results = await runImport("candidates", rows, ["fullName", "email", "phone"], { createCompanies: false }, progress);
    expect(results.map((r) => [r.line, r.status])).toEqual([[2, "added"], [3, "exists"], [4, "fix"]]);
    expect(results[1]?.link).toBe("#/candidates/cand_9");
    expect(results[2]?.message).toBe("phone: is not a valid phone number");
    expect(progress).toHaveBeenLastCalledWith(3);
    expect(sentBody(post)).toMatchObject({ firstName: "Siti", email: "siti@example.com", phone: null });
  });

  it("joins a candidate already in HyPlug, saying what showed it and what the row added (1.192.0)", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValueOnce(ok({
      candidate: { id: "cand_9" }, joinedBy: "phone", filled: ["phone", "linkedinUrl"],
    })).mockResolvedValueOnce(ok({ candidate: { id: "cand_8" }, joinedBy: "email", filled: [] }));
    const results = await runImport("candidates", [["Farid Hassan", "012-345 6789"], ["Mei Tan", "mei@example.com"]], ["fullName", "phone"], { createCompanies: false }, vi.fn());
    expect(sentBody(post)).toMatchObject({ firstName: "Farid", joinExisting: true });
    expect(results[0]).toMatchObject({ status: "exists", link: "#/candidates/cand_9",
      message: "Already in HyPlug (the same phone and name): added their phone, LinkedIn. Nothing they had was changed." });
    expect(results[1]?.message).toBe("Already in HyPlug (the same email): nothing new to add. Nothing they had was changed.");
  });

  it("reports someone already there by LinkedIn or phone and name, refused as one you may not see or change, as already there", async () => {
    vi.spyOn(api, "POST")
      .mockResolvedValueOnce(failure("CANDIDATE_DUPLICATE_LINKEDIN", "Another candidate already has this LinkedIn profile.", {}, 409))
      .mockResolvedValueOnce(failure("CANDIDATE_DUPLICATE_PHONE", "Another candidate with this name already has this phone number.", { existingCandidateId: "cand_7" }, 409));
    const results = await runImport("candidates", [["Mei Tan", "linkedin.com/in/mei-tan"], ["Farid Hassan", ""]], ["fullName", "linkedinUrl"], { createCompanies: false }, vi.fn());
    expect(results.map((r) => r.status)).toEqual(["exists", "exists"]);
    expect(results[0]?.message).toBe("Another candidate already has this LinkedIn profile.");
    expect(results[1]?.link).toBe("#/candidates/cand_7");
  });

  it("finds contacts' companies by name, adding missing ones once", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [{ id: "comp_a", name: "Nestlé Malaysia" }], nextCursor: null }));
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) =>
      Promise.resolve(ok(path === "/v1/companies" ? { id: "comp_new" } : { id: "cont_x" }))) as never);
    const rows = [["nestle malaysia", "Aina"], ["Grab", "Wei"], ["Grab", "Mei"]];
    const results = await runImport("contacts", rows, ["company", "fullName"], { createCompanies: true }, vi.fn());
    expect(results.every((r) => r.status === "added")).toBe(true);
    const calls: [string, unknown][] = post.mock.calls.map((c) => [String(c[0]), (c[1] as { body: unknown }).body]);
    expect(calls.filter(([path]) => path === "/v1/companies")).toHaveLength(1);
    expect(calls).toContainEqual(["/v1/contacts", expect.objectContaining({ companyId: "comp_a", firstName: "Aina" })]);
    expect(calls).toContainEqual(["/v1/contacts", expect.objectContaining({ companyId: "comp_new", firstName: "Mei" })]);
  });
});

describe("the rows to fix", () => {
  it("puts each problem under Problem, even when the row from Excel is short", () => {
    expect(rowsToFix(["First Name", "Last Name", "Email", "Phone"], [["Siti", "Nur"]], [{ line: 2, message: "Email is required" }]))
      .toEqual([["First Name", "Last Name", "Email", "Phone", "Problem"], ["Siti", "Nur", "", "", "Email is required"]]);
  });

  it("is always a CSV file", () => {
    expect(toFixName("Candidates.xlsx")).toBe("to-fix-Candidates.csv");
    expect(toFixName("current.csv")).toBe("to-fix-current.csv");
  });
});
