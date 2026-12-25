// Finding waiting companies' LinkedIn pages (1.271.0): the LinkedIn companion
// looks each one up by its name in this browser, one at a time with a pause
// between them, and a page chosen is read for the fields JobAdder left empty,
// then saved on the Waiting list. LinkedIn asking the person for something
// (to sign in, a check, a limit) stops it: what is found so far stays.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, ApiError, unwrap } from "../../api/client";
import { fieldErrors } from "../forms";
import { foundNoPage, reasonFor } from "../linkedin/byHandWords";
import { GIVE_UP_MS, useLinkedinAsk } from "../linkedin/linkedinAsk";
import type { LinkedinAbout } from "../linkedinCompany";
import type { LinkedinCompanyFound } from "../LinkedinPageFinder";
import type { Item } from "./WaitingBucket";
import { editOf, type Form, openForm, type WaitingRecord } from "./waitingForm";
import { fillFrom, type Laid, laidWords, sameNamed, searchName } from "./waitingLinkedin";
import { type Narrow, reread, waitingQuery } from "./waitingQuery";

/** LinkedIn limits how much one person looks up: at most this many at a time. */
export const AT_ONCE = 25;
/** This many in a row that LinkedIn could not do: it is not looked further. */
const GIVE_UP_AFTER = 3;

export interface Row {
  item: Item;
  state: "waiting" | "looking" | "found" | "none" | "failed" | "saving" | "saved";
  found: LinkedinCompanyFound[];
  /** The page chosen for it ("": none). */
  pick: string;
  /** What came of it, in words. */
  said?: string | undefined;
  /** What the page chosen says, read already: one that could not be saved is not read again. */
  about?: { of: string; says: LinkedinAbout } | undefined;
  /** The page someone else put on it meanwhile, which stays. */
  theirs?: string;
  /** Saved, and HyPlug has a company with that page (or name) already. */
  inHyplug?: WaitingRecord["inHyplug"];
}
/** Which companies are looked up: those ticked, or the ones of the list shown. */
export type From = { ids: string[] } | { narrow: Narrow; q: string };

const between = () => new Promise<void>((resolve) => { setTimeout(resolve, 2_500 + Math.random() * 2_500); });

const readRecord = async (recordId: string) => unwrap(await api.GET("/v1/jobadder/transfer/waiting/{recordId}", { params: { path: { recordId } } }));

const keyOf = (from: From) => JSON.stringify("ids" in from ? [...from.ids].sort() : from);

/** The next companies without a page, never one looked up already (seen), and whether they are the last. */
async function nextOf(from: From, seen: ReadonlySet<string>): Promise<{ batch: Item[]; last: boolean }> {
  const out: Item[] = [];
  if ("ids" in from) {
    const left = from.ids.filter((id) => !seen.has(id));
    while (left.length > 0 && out.length < AT_ONCE) {
      const records = await Promise.all(left.splice(0, AT_ONCE - out.length).map(readRecord));
      out.push(...records.map((r) => r.item).filter((it) => !it.linkedinUrl));
    }
    return { batch: out, last: left.length === 0 };
  }
  let after: number | null = 0;
  while (after !== null && out.length < AT_ONCE) {
    const page = await waitingQuery("companies", "waiting", { ...from.narrow, linkedin: "none" }, from.q, after).queryFn({ signal: new AbortController().signal });
    out.push(...page.items.filter((it) => !seen.has(it.id)));
    after = page.next;
  }
  return { batch: out.slice(0, AT_ONCE), last: after === null && out.length <= AT_ONCE };
}

/** The company a LinkedIn page is of, however its address is written. */
const pageOf = (url: string) => (/\/company\/([^/?#]+)/i.exec(url)?.[1] ?? url).toLowerCase();

/** Puts a page on a waiting company, with what the page says for its empty fields (about null: LinkedIn did not show it).
 *  One that someone else put another page on meanwhile is left as it is (theirs). */
async function savePage(row: Row, about: LinkedinAbout | null): Promise<{ saved: WaitingRecord; laid: Laid } | { theirs: string }> {
  const record = await readRecord(row.item.id); // as it is now: someone may have typed in it meanwhile
  const opened = openForm(record.editable);
  const theirs = opened.linkedinUrl?.text.trim() ?? "";
  if (theirs && pageOf(theirs) !== pageOf(row.pick)) return { theirs };
  const filled = about ? fillFrom(record.editable, opened, about) : { form: opened, laid: {} };
  const send = async (form: Form) => {
    const body = editOf(record.editable, { ...form, linkedinUrl: { text: row.pick, pick: null, back: false } }, record.version);
    if (!body) return record; // someone put this very page in meanwhile, and nothing is empty
    return unwrap(await api.PATCH("/v1/jobadder/transfer/waiting/{recordId}", { params: { path: { recordId: row.item.id } }, body }));
  };
  try {
    return { saved: await send(filled.form), laid: filled.laid };
  } catch (e) {
    // What LinkedIn says of one field is not a value HyPlug takes: the page and the rest go in without it.
    const refused = Object.keys(fieldErrors(e)).filter((f) => f in filled.laid);
    if (refused.length === 0) throw e;
    const without = Object.fromEntries(Object.entries(filled.form).map(([f, b]) => [f, refused.includes(f) ? opened[f as keyof Form] ?? b : b])) as Form;
    return { saved: await send(without), laid: Object.fromEntries(Object.entries(filled.laid).filter(([f]) => !refused.includes(f))) };
  }
}

/** gap: the pause between two companies (tests make it none). */
export function useFindPages(gap: () => Promise<void> = between) {
  const client = useQueryClient();
  const { ask, stop: stopAsking } = useLinkedinAsk(GIVE_UP_MS.search);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState<"" | "looking" | "saving">("");
  /** Why LinkedIn stopped it, for the person to put right. */
  const [why, setWhy] = useState("");
  const [error, setError] = useState<unknown>(null);
  /** The ones asked for (keyOf) that have all been looked up. */
  const [allOf, setAllOf] = useState("");
  const run = useRef({ stopped: true });
  const seen = useRef(new Set<string>());
  useEffect(() => () => { run.current.stopped = true; }, []);

  const put = (id: string, now: Partial<Row>) => { setRows((rs) => rs.map((r) => (r.item.id === id ? { ...r, ...now } : r))); };
  /** Done, or stopped: what was not looked up yet goes, and one being saved is as it was. */
  const halt = () => {
    run.current.stopped = true;
    setBusy("");
    setRows((rs) => rs.filter((r) => r.state !== "waiting" && r.state !== "looking").map((r) => (r.state === "saving" ? { ...r, state: "found", said: undefined } : r)));
  };
  /** Runs one of the two; whatever it was at when it ends is let go (halt). */
  const start = async (what: "looking" | "saving", work: (stopped: () => boolean) => Promise<void>) => {
    const mine = { stopped: false };
    run.current = mine;
    setBusy(what);
    setWhy("");
    setError(null);
    try {
      await work(() => mine.stopped);
    } catch (e) {
      if (!mine.stopped) setError(e);
    } finally {
      if (run.current === mine && !mine.stopped) halt();
    }
  };

  const look = (from: From) => start("looking", async (stopped) => {
    const { batch, last } = await nextOf(from, seen.current);
    if (stopped()) return;
    if (batch.length === 0) { setAllOf(keyOf(from)); return; }
    // Those still to be saved stay, so that nothing chosen is lost by looking on.
    setRows((rs) => [...rs.filter((r) => r.state === "found" && r.pick), ...batch.map((item): Row => ({ item, state: "waiting", found: [], pick: "" }))]);
    let failed = 0;
    for (const [i, item] of batch.entries()) {
      if (i > 0) await gap();
      if (stopped()) return;
      put(item.id, { state: "looking" });
      try {
        const answer = await ask<{ companies: LinkedinCompanyFound[] }>("companySearch", { name: searchName(item.name) });
        if (!answer || stopped()) return;
        failed = 0;
        seen.current.add(item.id);
        put(item.id, answer.companies.length === 0 ? { state: "none" } : { state: "found", found: answer.companies, pick: sameNamed(item.name, answer.companies)?.url ?? "" });
      } catch (e) {
        if (stopped()) return;
        if (foundNoPage(e)) { seen.current.add(item.id); failed = 0; put(item.id, { state: "none" }); continue; }
        put(item.id, { state: "failed", said: "LinkedIn could not look this one up just now." });
        const reason = reasonFor(e);
        if (reason || ++failed >= GIVE_UP_AFTER) { setWhy(reason || "LinkedIn is not answering just now. Try again in a while."); return; }
      }
    }
    if (last && batch.every((it) => seen.current.has(it.id))) setAllOf(keyOf(from)); // one LinkedIn could not do is tried again by looking on
  });

  const save = () => start("saving", async (stopped) => {
    const chosen = rows.filter((r) => r.state === "found" && r.pick);
    let changed = false; // the list shown is not as it is now
    try {
      for (const [i, row] of chosen.entries()) {
        if (i > 0) await gap();
        if (stopped()) return;
        put(row.item.id, { state: "saving", said: "Reading its LinkedIn page…" });
        let about = row.about?.of === row.pick ? row.about.says : null;
        try {
          about ??= await ask<LinkedinAbout>("companyAbout", { company_url: row.pick });
          if (!about || stopped()) return;
        } catch (e) {
          if (stopped()) return;
          const reason = reasonFor(e);
          if (reason) { setWhy(`${reason} What is chosen here is kept: press Save again after that.`); return; }
        }
        try {
          const now = await savePage(row, about);
          changed = true;
          if ("theirs" in now) { put(row.item.id, { state: "failed", theirs: now.theirs, said: "Someone chose another LinkedIn page for it meanwhile: it is left as it is." }); continue; }
          put(row.item.id, { state: "saved", inHyplug: now.saved.inHyplug, said: `Saved: ${laidWords(now.laid, ["its LinkedIn page"])}.${about ? "" : " LinkedIn did not show the page’s details just now."}` });
        } catch (e) {
          if (e instanceof ApiError && (e.code === "JOBADDER_NOT_WAITING" || e.code === "NOT_FOUND")) { put(row.item.id, { state: "failed", said: e.message }); continue; }
          // Not saved, but still to be: its page stays chosen, for Save to try again.
          const here = e instanceof ApiError && e.code !== "JOBADDER_TRANSFER_BUSY"; // about this one; else none of them can be saved now
          put(row.item.id, { state: "found", said: here ? `Not saved: ${e.code === "CONFLICT_STALE_VERSION" ? "someone else changed it just then." : e.message}` : undefined, about: about ? { of: row.pick, says: about } : undefined });
          if (!here) { setWhy(`${e instanceof ApiError ? e.message : "HyPlug did not answer just now."} What is chosen here is kept: press Save again in a moment.`); return; }
        }
      }
    } finally {
      if (changed) void reread(client);
    }
  });

  return {
    rows, busy, why, error, isAll: (from: From) => allOf === keyOf(from), look: (from: From) => { void look(from); }, save: () => { void save(); },
    stop: () => { stopAsking(); halt(); },
    /** Another page chosen for one of them, or none. */
    choose: (id: string, pick: string) => { put(id, { pick, said: undefined }); },
  };
}
