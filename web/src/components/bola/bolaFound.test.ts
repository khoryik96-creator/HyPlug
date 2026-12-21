import { describe, expect, it } from "vitest";

import { EMPTY } from "../search/candidateSearch";
import { offerWords } from "./bolaOffers";
import { foundSummary, lastFolder, namedFolder, nameOf, pickFolder, plainSearch, searchBody, searchFromHash, searchHref, whyLine } from "./bolaFound";

const folder = (id: string, name: string) => ({ id, kind: "candidate" as const, name, ownerId: "usr_1", mine: true, sharedWith: [], itemCount: 0, version: 1, createdAt: "", updatedAt: "" });

describe("Bola's search, as the app runs it", () => {
  it("asks for one more than it may save, to tell more than 50", () => {
    expect(searchBody({ boolean: " snowflake ", location: " Penang " })).toEqual({ limit: 51, skillsMatch: "all", boolean: "snowflake", location: "Penang" });
    expect(searchBody({ boolean: "  " })).toEqual({ limit: 51, skillsMatch: "all" });
  });

  it("sums up who was found", () => {
    expect(foundSummary(0)).toBe("Found nobody.");
    expect(foundSummary(4)).toBe("Found 4:");
    expect(foundSummary(23)).toBe("Found 23; top 10:");
    expect(foundSummary(51)).toBe("Found more than 50; top 10:");
  });

  it("opens the Candidates page with the same search, and reads it back from there", () => {
    const href = searchHref({ boolean: '"SAP FICO" AND consultant', location: "Penang" });
    expect(href).toBe("#/candidates?boolean=%22SAP+FICO%22+AND+consultant&location=Penang");
    expect(searchFromHash(EMPTY, href)).toEqual({ ...EMPTY, boolean: '"SAP FICO" AND consultant', location: "Penang" });
    expect(searchFromHash(EMPTY, "#/candidates?q=dana")).toBeNull();
    expect(searchFromHash(EMPTY, "#/candidates")).toBeNull();
  });

  it("says why in one line: the CV's words, else the profile", () => {
    const hit = (cvSnippet: string | null, matchedIn: ("cv" | "profile")[]) => ({ candidate: { id: "c", fullName: "Dana Lim" } as never, matchedIn, cvSnippet });
    expect(whyLine(hit("[[Data]] [[engineer]] who led [[Snowflake]] and [[data]] work", ["cv"]))).toBe("CV mentions Data, engineer, Snowflake");
    expect(whyLine(hit(null, ["profile"]))).toBe("Their profile matches the search");
    expect(whyLine(hit("x".repeat(200), ["cv"]), 20)).toBe(`CV: “${"x".repeat(19)}…”`);
  });

  it("finds that folder: the one named, else the one this chat saved to last", () => {
    const folders = [folder("fld_a", "Q1 Finance"), folder("fld_b", "Data engineers – Snowflake")];
    const answers = [{ actions: [] }, { actions: [{ folderId: "fld_b" }, { folderId: undefined }] }, { actions: [{ folderId: "fld_a" }] }] as never;
    expect(lastFolder(answers)).toBe("fld_b");
    expect(pickFolder(folders, " q1 finance ", "fld_b")?.id).toBe("fld_a");
    expect(pickFolder(folders, "No such folder", "fld_b")?.id).toBe("fld_b");
    expect(pickFolder(folders, null, undefined)).toBeUndefined();
  });

  it("without the AI, reads a plain search phrase as its words", () => {
    expect(plainSearch("search data engineer snowflake")).toEqual({ boolean: "data engineer snowflake" });
    expect(plainSearch("Find data engineers with Snowflake.")).toEqual({ boolean: "data engineer* snowflake" });
    expect(plainSearch("search for SAP FICO consultants in Penang with 5+ years")).toEqual({ boolean: "sap fico consultant* penang" });
    expect(plainSearch("look for business analysts")).toEqual({ boolean: "business analyst*" });
    expect(plainSearch("what is new?")).toBeNull();
    expect(plainSearch("/find dana")).toBeNull();
    expect(plainSearch("search for candidates")).toBeNull();
    expect(nameOf({ boolean: "data engineer* snowflake" })).toBe("Data engineer snowflake");
  });

  it("says a search and a folder offer in words where they cannot be cards", () => {
    expect(offerWords({ kind: "search", label: "", candidateId: "", text: "Data", search: { boolean: "snowflake", location: "Penang" } }, []))
      .toBe("Search HyPlug for snowflake in Penang (open Bola in HyPlug to see who and save them to a folder)");
    expect(offerWords({ kind: "folder", label: "Candidate 1", candidateId: "c1", text: "", folder: "Q1 Finance" }, [{ label: "Candidate 1", candidateId: "c1", name: "Arif Rahman" }]))
      .toBe("Add Arif Rahman to Q1 Finance");
  });

  it("takes \"that folder\" as no name: the chat's last", () => {
    expect(namedFolder("that folder")).toBeNull();
    expect(namedFolder(" The same folder ")).toBeNull();
    expect(namedFolder(undefined)).toBeNull();
    expect(namedFolder("Q1 Finance")).toBe("Q1 Finance");
  });
});
