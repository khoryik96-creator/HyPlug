// The docked mail panel's folders as a rail of icons: named on hover, unread
// counts in a badge, the folder shown marked, a folder of one's own by its
// first letters.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { folderInitials, OutlookFolderRail } from "./OutlookFolderRail";

afterEach(cleanup);

const folder = (id: string, name: string, kind: string | null, unread = 0, parentId: string | null = null) =>
  ({ id, name, kind, parentId, unread, total: unread + 5 }) as never;
const folders = [
  folder("in", "Inbox", "inbox", 3), folder("js", "Jobstreet", null, 127, "in"), folder("dr", "Drafts", "drafts"),
  folder("se", "Sent Items", "sentitems"), folder("kc", "Key Clients", null),
];

describe("the mail panel's folder rail", () => {
  it("shows each folder as an icon named on hover, its unread count in a badge, the one shown marked", () => {
    const choose = vi.fn();
    render(<OutlookFolderRail folders={folders} active="js" onChoose={choose} />);
    const rail = screen.getByRole("navigation", { name: "Outlook folders" });
    const inbox = within(rail).getByRole("button", { name: "Inbox, 3 unread" });
    expect(inbox.getAttribute("data-tip")).toBe("Inbox");
    expect(inbox.querySelector("svg")).toBeTruthy(); // Outlook's own folder: its icon
    const jobstreet = within(rail).getByRole("button", { name: "Jobstreet, 127 unread" });
    expect(jobstreet.getAttribute("aria-current")).toBe("page");
    expect(jobstreet.textContent).toBe("Jo99+"); // one of their own: its first letters, the count kept short
    expect(within(rail).getByRole("button", { name: "Drafts" }).textContent).toBe(""); // nothing unread: no badge
    fireEvent.click(within(rail).getByRole("button", { name: "Sent Items" }));
    expect(choose).toHaveBeenCalledWith(folders[3]);
    expect(within(rail).getAllByRole("button").map((b) => b.getAttribute("data-tip"))).toEqual(["Inbox", "Jobstreet", "Drafts", "Sent Items", "Key Clients"]);
  });

  it("names a folder of one's own by its first letters", () => {
    expect(folderInitials("Jobstreet")).toBe("Jo");
    expect(folderInitials("key clients 2026")).toBe("KC");
    expect(folderInitials("  ")).toBe("?");
  });
});
