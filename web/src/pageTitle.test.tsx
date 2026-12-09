import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PageContext } from "./components/keptPages";
import { SectionTitle, setTitleCounts, titleWithCounts, usePageTitle } from "./pageTitle";

afterEach(() => { cleanup(); setTitleCounts({ importing: 0, done: 0, failed: 0 }); });

function Record({ name }: { name?: string }) {
  usePageTitle(name);
  return null;
}
const Page = ({ hidden = false, name }: { hidden?: boolean; name?: string }) => (
  <PageContext.Provider value={{ key: "#/x", hidden }}><Record name={name} /></PageContext.Provider>
);

describe("the browser tab's title", () => {
  it("names the section open, and the record a page shows instead while it is shown", () => {
    const view = render(<><SectionTitle name="Candidates" /><Page /></>);
    expect(document.title).toBe("Candidates · HyPlug");
    view.rerender(<><SectionTitle name="Candidates" /><Page name="Siti Aminah" /></>);
    expect(document.title).toBe("Siti Aminah · HyPlug");
    view.rerender(<><SectionTitle name="Jobs" /></>); // the record's page left
    expect(document.title).toBe("Jobs · HyPlug");
    view.unmount(); // signed out
    expect(document.title).toBe("HyPlug");
  });

  it("counts the imports as one number, as CV Studio's tab does, and none at 0", () => {
    expect(titleWithCounts("Candidates · HyPlug", { importing: 1, done: 2, failed: 1 })).toBe("(4) Candidates · HyPlug");
    expect(titleWithCounts("Candidates · HyPlug", { importing: 0, done: 0, failed: 1 })).toBe("(1) Candidates · HyPlug");
    expect(titleWithCounts("HyPlug", { importing: 0, done: 0, failed: 0 })).toBe("HyPlug");
  });

  it("replaces a count the title had, never doubling it (the older \"(1… 2✓ 1✗)\" too)", () => {
    expect(titleWithCounts("(4) HyPlug", { importing: 0, done: 1, failed: 0 })).toBe("(1) HyPlug");
    expect(titleWithCounts("(4) HyPlug", { importing: 0, done: 0, failed: 0 })).toBe("HyPlug");
    expect(titleWithCounts("(1… 2✓ 1✗) HyPlug", { importing: 0, done: 0, failed: 0 })).toBe("HyPlug");
    expect(titleWithCounts("(2✓) Jobs · HyPlug", { importing: 2, done: 0, failed: 0 })).toBe("(2) Jobs · HyPlug");
  });

  it("keeps a record's name that starts with a number in brackets whole", () => {
    render(<><SectionTitle name="Jobs" /><Page name="(2) Account Executives" /></>);
    expect(document.title).toBe("(2) Account Executives · HyPlug");
    setTitleCounts({ importing: 1, done: 0, failed: 0 });
    expect(document.title).toBe("(1) (2) Account Executives · HyPlug");
  });

  it("is never set by a page kept open behind the one shown", () => {
    render(<><SectionTitle name="Jobs" /><Page hidden name="Siti Aminah" /></>);
    expect(document.title).toBe("Jobs · HyPlug");
  });

  it("keeps the bell's import counts in front of whatever is open", () => {
    const view = render(<><SectionTitle name="Candidates" /><Page name="Siti Aminah" /></>);
    setTitleCounts({ importing: 1, done: 2, failed: 0 });
    expect(document.title).toBe("(3) Siti Aminah · HyPlug");
    view.rerender(<><SectionTitle name="Contacts" /></>);
    expect(document.title).toBe("(3) Contacts · HyPlug");
  });
});

it("is named by a record's page as its open-record tab is (a job by its title and company)", async () => {
  const { useTabName } = await import("./components/openRecords");
  function JobPage() { useTabName("#/jobs/jo_1", "Finance Manager · Contoh Berhad"); return null; }
  render(<><SectionTitle name="Jobs" /><PageContext.Provider value={{ key: "#/jobs/jo_1", hidden: false }}><JobPage /></PageContext.Provider></>);
  expect(document.title).toBe("Finance Manager · Contoh Berhad · HyPlug");
});
