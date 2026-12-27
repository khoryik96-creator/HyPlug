import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, postsTo, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { CandidateList } from "./CandidateList";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  window.location.hash = "";
  vi.restoreAllMocks();
});

const FOLDER = "fld_01jbz6w0m0k8q9x2r3s4t5v6w7";

function answer() {
  return ((path: string) => {
    if (path === "/v1/candidates") return Promise.resolve(ok({ items: [], nextCursor: null }));
    if (path === "/v1/folders") return Promise.resolve(ok({ items: [{ id: FOLDER, kind: "candidate", name: "Data engineers – Snowflake", ownerId: "usr_1", mine: true, sharedWith: [], itemCount: 2, version: 1, createdAt: "", updatedAt: "" }] }));
    if (path === "/v1/me/preferences") return Promise.resolve(ok({ candidateColumns: null }));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/users") return Promise.resolve(ok({ items: [] }));
    return Promise.resolve(ok({ tags: [], skills: [], industries: [], specializations: [], certifications: [] }));
  }) as never;
}

describe("the candidates page opened from Bola (1.250.0)", () => {
  it("runs Bola's search given in the address, by words even when Meaning is kept on", async () => {
    localStorage.setItem("hiringplug.candidates.meaning", "1");
    window.location.hash = "#/candidates?boolean=%22data+engineer%22+AND+snowflake&location=Penang";
    vi.spyOn(api, "GET").mockImplementation(answer());
    const post = postsTo("/v1/candidates/search").mockResolvedValue(ok({ items: [], nextCursor: null, terms: [] }));
    renderWithClient(<CandidateList />);
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/candidates/search", expect.anything()); });
    expect(sentBody(post)).toMatchObject({ boolean: '"data engineer" AND snowflake', location: "Penang" });
    expect(sentBody(post)).not.toHaveProperty("meaning");
  });

  it("opens the folder given in the address, with no search left over", async () => {
    sessionStorage.setItem("hiringplug.candidateSearch", JSON.stringify({ boolean: "left over" }));
    window.location.hash = `#/candidates?folder=${FOLDER}`;
    const get = vi.spyOn(api, "GET").mockImplementation(answer());
    const post = postsTo("/v1/candidates/search").mockResolvedValue(ok({ items: [] }));
    renderWithClient(<CandidateList canFolders meId="usr_1" />);
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/candidates", { params: { query: { folder: FOLDER } } }); });
    expect(post).not.toHaveBeenCalledWith("/v1/candidates/search", expect.anything());
    expect(await screen.findAllByText("Data engineers – Snowflake")).not.toHaveLength(0);
  });

  it("already on the page, Open in search runs Bola's search and Open folder opens the folder", async () => {
    window.location.hash = "#/candidates";
    const get = vi.spyOn(api, "GET").mockImplementation(answer());
    const post = postsTo("/v1/candidates/search").mockResolvedValue(ok({ items: [], nextCursor: null, terms: [] }));
    renderWithClient(<CandidateList canFolders meId="usr_1" />);
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/candidates", expect.anything()); });
    window.location.hash = "#/candidates?boolean=snowflake";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/candidates/search", expect.anything()); });
    expect(sentBody(post)).toMatchObject({ boolean: "snowflake" });
    window.location.hash = `#/candidates?folder=${FOLDER}`;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/candidates", { params: { query: { folder: FOLDER } } }); });
  });

  it("Open in search looks through everyone, not the folder opened last on this device", async () => {
    localStorage.setItem("hiringplug.folder.candidate", FOLDER);
    window.location.hash = "#/candidates?boolean=snowflake";
    vi.spyOn(api, "GET").mockImplementation(answer());
    const post = postsTo("/v1/candidates/search").mockResolvedValue(ok({ items: [], nextCursor: null, terms: [] }));
    renderWithClient(<CandidateList canFolders meId="usr_1" />);
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/candidates/search", expect.anything()); });
    fireEvent.click(screen.getByRole("button", { name: "Folders" })); // over the list: none of them is open
    expect(await screen.findAllByText("Data engineers – Snowflake")).not.toHaveLength(0); // the folders are known
    await waitFor(() => { expect(sentBody(post, post.mock.calls.length - 1)).toMatchObject({ boolean: "snowflake" }); });
    for (let i = 0; i < post.mock.calls.length; i++) expect(sentBody(post, i)).not.toHaveProperty("folderId");
  });
});
