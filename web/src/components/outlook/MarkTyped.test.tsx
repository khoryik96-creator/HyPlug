import { expect, it } from "vitest";

import { typedParts } from "./MarkTyped";

/** The text with what is marked in brackets. */
const marked = (text: string, search: string) => typedParts(text, search).map((part, i) => (i % 2 === 1 ? `[${part}]` : part)).join("");

it("marks the words together where they stand together, whatever the signs between them", () => {
  expect(marked("RE: CVs Review - Head of Group Finance + AI (5+2)", "head of group finance ai")).toBe("RE: CVs Review - [Head of Group Finance + AI] (5+2)");
  expect(marked("Automatic reply: CVs Review - Head", "RE: CV Review")).toBe("Automatic reply: [CVs Review] - Head");
  expect(marked("Finance Managers (2)", "finance manager")).toBe("[Finance Managers] (2)");
  expect(marked("Finance Manager (2)", "finance managers")).toBe("[Finance Manager] (2)");
  expect(marked("Notes from O’Brien", "o'brien")).toBe("Notes from [O’Brien]");
  expect(marked("Head of Group Finance", "head of group fin")).toBe("[Head of Group Fin]ance");
});

it("else marks each word where one begins, without the small ones", () => {
  expect(marked("Director of Group IT Finance", "head of group finance")).toBe("Director of [Group] IT [Finance]");
  expect(marked("Unlimited items for IT", "it limited")).toBe("Unlimited items for [IT]");
  expect(marked("面试 林美玲", "美玲")).toBe("面试 林[美玲]");
});

it("marks an address only whole", () => {
  expect(marked("Company of the example", "mei@example.com")).toBe("Company of the example");
  expect(marked("Undelivered: mei@example.com", "mei@example.com offer")).toBe("Undelivered: mei@example.com");
  expect(marked("Undelivered: mei@example.com", "mei@example.com")).toBe("Undelivered: [mei@example.com]");
});

it("marks nothing where nothing was typed, and takes signs as signs", () => {
  expect(marked("Offer letter", "")).toBe("Offer letter");
  expect(marked("Offer letter (2)", "(+*")).toBe("Offer letter (2)");
  expect(marked("The offer", "the")).toBe("[The] offer");
  expect(marked("", "offer")).toBe("");
});
