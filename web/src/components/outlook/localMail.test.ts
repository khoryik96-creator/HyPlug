// The emails kept in this browser: per signed-in person, for 14 days, at most
// 500 each, never a very large one; forgotten at sign-out.
import { describe, expect, it } from "vitest";

import { KEEP_AT_MOST, KEEP_DAYS, KEEP_LARGEST, LocalMail, type Shelf } from "./localMail";

type Row = Parameters<Shelf["put"]>[0];

function memoryShelf(): Shelf & { rows: Map<string, Row> } {
  const rows = new Map<string, Row>();
  return {
    rows,
    get: (key) => Promise.resolve(rows.get(key)),
    put: (row) => { rows.set(row.key, row); return Promise.resolve(); },
    count: (owner) => Promise.resolve([...rows.values()].filter((r) => r.owner === owner).length),
    oldest: (owner, n, before = Number.MAX_SAFE_INTEGER) => Promise.resolve([...rows.values()]
      .filter((r) => r.owner === owner && r.savedAt < before).sort((a, b) => a.savedAt - b.savedAt).slice(0, n).map((r) => r.key)),
    remove: (keys) => { for (const k of keys) rows.delete(k); return Promise.resolve(); },
    clear: () => { rows.clear(); return Promise.resolve(); },
  };
}

const body = (text: string) => ({ body: { text, truncated: false, html: null, blockedImages: 0, missingPictures: 0, from: null, to: [], cc: [], sentAt: null, importance: "normal" as const } });

describe("the emails kept in this browser", () => {
  it("gives back an email kept, only to whoever kept it, and only for 14 days", async () => {
    const shelf = memoryShelf();
    let who: string | null = "t1:avery";
    let now = Date.UTC(2026, 11, 1);
    const mail = new LocalMail(shelf, () => who, () => now);
    await mail.keep("body", "omg_1", body("Hi Avery"));
    expect(await mail.read("body", "omg_1")).toEqual(body("Hi Avery"));
    expect(await mail.read("files", "omg_1")).toBeNull(); // its attachments were not kept

    who = "t1:jordan"; // someone else signed in on this browser
    expect(await mail.read("body", "omg_1")).toBeNull();
    who = null; // nobody
    expect(await mail.read("body", "omg_1")).toBeNull();

    who = "t1:avery";
    now += (KEEP_DAYS + 1) * 86_400_000;
    expect(await mail.read("body", "omg_1")).toBeNull(); // too old: read from the server again
  });

  it("keeps at most 500 emails a person, the newest, and none too large to keep", async () => {
    const shelf = memoryShelf();
    let now = 0;
    const mail = new LocalMail(shelf, () => "t1:avery", () => now);
    for (let i = 0; i < KEEP_AT_MOST * 2 + 5; i++) {
      now += 1000;
      await mail.keep("body", `omg_${String(i)}`, body(`Email ${String(i)}`));
    }
    expect(shelf.rows.size).toBe(KEEP_AT_MOST * 2);
    expect(await mail.read("body", "omg_0")).toBeNull(); // the oldest went
    expect(await mail.read("body", `omg_${String(KEEP_AT_MOST * 2 + 4)}`)).not.toBeNull();

    await mail.keep("body", "omg_big", body("x".repeat(KEEP_LARGEST)));
    expect(await mail.read("body", "omg_big")).toBeNull();
  });

  it("forgets everything at sign-out, and does without a browser that keeps nothing", async () => {
    const shelf = memoryShelf();
    const mail = new LocalMail(shelf, () => "t1:avery");
    await mail.keep("body", "omg_1", body("Hi"));
    await mail.forget();
    expect(shelf.rows.size).toBe(0);

    const none = new LocalMail(null, () => "t1:avery");
    expect(none.available).toBe(false);
    await none.keep("body", "omg_1", body("Hi"));
    expect(await none.read("body", "omg_1")).toBeNull();
  });

  it("reads from the server when the browser's store fails", async () => {
    const broken: Shelf = {
      get: () => Promise.reject(new Error("closed")), put: () => Promise.reject(new Error("full")),
      count: () => Promise.resolve(0), oldest: () => Promise.resolve([]), remove: () => Promise.resolve(), clear: () => Promise.reject(new Error("closed")),
    };
    const mail = new LocalMail(broken, () => "t1:avery");
    await mail.keep("body", "omg_1", body("Hi"));
    expect(await mail.read("body", "omg_1")).toBeNull();
    await mail.forget();
  });
});
