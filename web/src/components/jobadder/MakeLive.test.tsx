import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { failure, ok, renderWithClient } from "../../test-utils";
import { MakeLive } from "./MakeLive";
import { waitingKey } from "./waitingQuery";

const NO = { companies: 0, contacts: 0, jobs: 0, placements: 0 };
const SORTED = { keep: 14, check: 0, moved: 0, dead: 0, unsorted: 0 };

describe("Make it live", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("does not repeat old numbers of what stays when they could not be read again", async () => {
    let companies = 2, reads = true;
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path.endsWith("/staying")
      ? reads ? ok({ contacts: 14, jobs: 0, placements: 0, buckets: SORTED }) : failure("INTERNAL", "Something went wrong.", {}, 500)
      : ok({ counts: { ...NO, contacts: 14 }, leftOut: { ...NO, companies }, buckets: SORTED, items: [], matched: 0, next: null }))) as never);
    const { client } = renderWithClient(<MakeLive holding busy={false} onStart={() => undefined} />);
    await waitFor(() => { expect(document.body.textContent).toContain("14 contacts of those waiting stay there too"); });

    companies = 1; reads = false; // one of them put back
    await act(async () => { await client.invalidateQueries({ queryKey: waitingKey }); });
    expect(await screen.findByText("Something went wrong.")).toBeTruthy();
    expect(document.body.textContent).not.toContain("of those waiting stay there too");
    expect(document.body.textContent).not.toContain("all stay");
  });
});
