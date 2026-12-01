// The CVs attached to a draft from HyPlug, seen as their PDF: one is dropped
// when its file is removed, or when a file of that name is attached another way.
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { useCvViews } from "./OutlookDraftFiles";

it("drops a CV's preview when its file is removed or replaced by one attached another way", () => {
  const { result } = renderHook(() => useCvViews());
  act(() => { result.current[1]("Hyppies CV - Siti.docx", "/v1/documents/doc_1/pdf"); });
  act(() => { result.current[1]("Terms.pdf", "/v1/documents/doc_2/file"); });
  expect(result.current[0]).toEqual({ "Hyppies CV - Siti.docx": "/v1/documents/doc_1/pdf", "Terms.pdf": "/v1/documents/doc_2/file" });
  act(() => { result.current[1]("Hyppies CV - Siti.docx"); }); // removed, or the recruiter's own file of that name
  expect(result.current[0]).toEqual({ "Terms.pdf": "/v1/documents/doc_2/file" });
});
