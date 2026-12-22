// A copy of the emails a person has opened, kept in this browser (as Outlook
// keeps mail on the computer), so an email opened once opens at once after,
// even after the page is reloaded. Kept per signed-in person, for 14 days and
// at most 500 emails each; never a draft; all of it forgotten at sign-out.
// Where the browser keeps nothing (a private window), mail is read from the
// server as before.
import type { Schemas } from "../../api/client";
import { getToken, signedInAs } from "../../auth";

/** What is kept of an email: its body, or the list of its attachments.
 * keyKept: the body was read once the server keeps its Message-ID on this mailbox's copy (1.182.2).
 * meetingRead: read once the server says which emails are meeting invitations (1.247.0).
 * asWritten: read once the server keeps the colours, lines and spacing it was written with (1.253.17). */
export type Kept = { body: Schemas["OutlookMessageBody"]; keyKept?: true; meetingRead?: true; asWritten?: true } | { files: Schemas["OutlookAttachmentList"] };
type Kind = "body" | "files";

/** How long, how many and how large (an email with large pictures in it is read from the server). */
export const KEEP_DAYS = 14;
export const KEEP_AT_MOST = 500;
export const KEEP_LARGEST = 2 << 20; // characters of an email's body

interface Row { key: string; owner: string; savedAt: number; value: string }

/** Where the copy lives: the browser's IndexedDB, or (tests) memory. Kept
 * emails are counted and found by age without reading them back. */
export interface Shelf {
  get(key: string): Promise<Row | undefined>;
  put(row: Row): Promise<void>;
  /** How many a person has kept. */
  count(owner: string): Promise<number>;
  /** The keys of a person's oldest, at most n; with before, only those kept before it. */
  oldest(owner: string, n: number, before?: number): Promise<string[]>;
  remove(keys: string[]): Promise<void>;
  clear(): Promise<void>;
}

export class LocalMail {
  constructor(private readonly shelf: Shelf | null, private readonly owner: () => string | null, private readonly now = () => Date.now()) {}

  /** Whether this browser keeps a copy (not in a private window, or without IndexedDB). */
  get available(): boolean { return this.shelf !== null; }

  async read(kind: Kind, messageId: string): Promise<Kept | null> {
    const owner = this.owner();
    if (!this.shelf || !owner) return null;
    try {
      const row = await this.shelf.get(`${owner}|${kind}|${messageId}`);
      if (!row || row.owner !== owner || this.now() - row.savedAt > KEEP_DAYS * 86_400_000) return null;
      return JSON.parse(row.value) as Kept;
    } catch {
      return null; // nothing kept, or the browser will not say: read it from the server
    }
  }

  async keep(kind: Kind, messageId: string, value: Kept): Promise<void> {
    const owner = this.owner();
    if (!this.shelf || !owner) return;
    const text = JSON.stringify(value);
    if (text.length > KEEP_LARGEST) return;
    try {
      await this.shelf.put({ key: `${owner}|${kind}|${messageId}`, owner, savedAt: this.now(), value: text });
      // Old ones go once a visit; past the most kept (a body and its files
      // each), the oldest go. Counted and found by age, never read back.
      const gone = this.swept ? [] : await this.shelf.oldest(owner, KEEP_AT_MOST * 2, this.now() - KEEP_DAYS * 86_400_000);
      this.swept = true;
      const over = (await this.shelf.count(owner)) - gone.length - KEEP_AT_MOST * 2;
      if (over > 0) gone.push(...(await this.shelf.oldest(owner, over + gone.length)).filter((k) => !gone.includes(k)).slice(0, over));
      if (gone.length) await this.shelf.remove(gone);
    } catch {
      // A full or closed store: the email is read from the server next time.
    }
  }

  private swept = false;

  async forget(): Promise<void> {
    try { await this.shelf?.clear(); } catch { /* nothing kept */ }
  }
}

const DB = "hyplug-mail";
const STORE = "kept";
const AGE = "age"; // [owner, savedAt]

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { r.onsuccess = () => { resolve(r.result); }; r.onerror = () => { reject(r.error ?? new Error("IndexedDB")); }; });
}

/** The browser's IndexedDB as a shelf; null where there is none. */
export function browserShelf(): Shelf | null {
  if (typeof indexedDB === "undefined") return null;
  let opened: Promise<IDBDatabase> | null = null;
  const db = () => {
    opened ??= new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 2);
      r.onupgradeneeded = () => {
        const store = r.result.objectStoreNames.contains(STORE) ? r.transaction?.objectStore(STORE) : r.result.createObjectStore(STORE, { keyPath: "key" });
        if (store && !store.indexNames.contains(AGE)) store.createIndex(AGE, ["owner", "savedAt"]);
      };
      r.onsuccess = () => { resolve(r.result); };
      r.onerror = () => { opened = null; reject(r.error ?? new Error("IndexedDB")); };
    });
    return opened;
  };
  const store = async (mode: IDBTransactionMode) => (await db()).transaction(STORE, mode).objectStore(STORE);
  const ages = (owner: string, before = Number.MAX_SAFE_INTEGER) => IDBKeyRange.bound([owner, 0], [owner, before], false, true);
  return {
    get: async (key) => request((await store("readonly")).get(key) as IDBRequest<Row | undefined>),
    put: async (row) => { await request((await store("readwrite")).put(row)); },
    count: async (owner) => request((await store("readonly")).index(AGE).count(ages(owner))),
    oldest: async (owner, n, before) => (await request((await store("readonly")).index(AGE).getAllKeys(ages(owner, before), n))).map(String),
    remove: async (keys) => { const s = await store("readwrite"); await Promise.all(keys.map((k) => request(s.delete(k)))); },
    clear: async () => { await request((await store("readwrite")).clear()); },
  };
}

/** This browser's copy, for whoever is signed in. */
export const localMail = new LocalMail(browserShelf(), () => signedInAs(getToken()));
