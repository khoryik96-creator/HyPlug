import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import type { Schemas } from "../api/client";
import { useAdCards } from "./adCards";

afterEach(cleanup);

type Ad = Schemas["JobAd"];
const ad = (id: string, title: string): Ad => ({
  id, version: 1, jobId: "jo_1", title, location: null, workType: null, workArrangement: null, salaryText: null, description: null,
  closesOn: null, status: "draft", publishedAt: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
  country: null, blindTitle: title, blindDescription: null, blindLocation: null, blindSalaryText: null, clientDescription: null,
  blindEdited: false, blindOutdated: false, publishBlind: true,
});
const newest = ad("ad_b", "Tax Manager");
const older = ad("ad_a", "Tax Associate");

it("acts on the ad opened last while it is open, else on the first one open", () => {
  const { result } = renderHook(({ list }) => useAdCards(list, ""), { initialProps: { list: [newest, older] } });
  expect(result.current.current?.id, "first seen: the newest, open").toBe(newest.id);
  act(() => { result.current.setOpen(older.id, true); });
  expect(result.current.current?.id, "opened under the newest").toBe(older.id);
  act(() => { result.current.setOpen(newest.id, false); result.current.setOpen(newest.id, true); });
  expect(result.current.current?.id, "the newest opened again").toBe(newest.id);
  act(() => { result.current.setOpen(newest.id, false); });
  expect(result.current.current?.id, "folded: back to the one still open").toBe(older.id);
  act(() => { result.current.setOpen(older.id, false); });
  expect(result.current.current).toBeUndefined();
});

it("takes an ad that comes in open (one just written) as the one opened last", () => {
  const { result, rerender } = renderHook(({ list }) => useAdCards(list, ""), { initialProps: { list: [older] } });
  act(() => { result.current.setOpen(older.id, false); result.current.setOpen(older.id, true); });
  rerender({ list: [newest, older] });
  expect(result.current.stateOf(newest).open).toBe(true);
  expect(result.current.stateOf(older).open, "the one open before stays open").toBe(true);
  expect(result.current.current?.id).toBe(newest.id);
});
