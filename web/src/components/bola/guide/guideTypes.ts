// Bola's tutorials (1.266.0): what a step is. Bola flies, as a ball leaving
// sparkles, to each thing a step names, says what it is, and goes on.
import type { Permission } from "../../../api/client";

export type TargetRole = "button" | "link" | "tab" | "box" | "tick" | "list" | "fold" | "setting" | "record";

/**
 * setting: a part of a Settings page, by its address there (as Settings' own search finds it); record: the first of a
 * list, by how its address begins. The rest by their words.
 *
 * Something on the screen, found as a person finds it: by what it is and the
 * words on it (its accessible name), so a tutorial needs no mark in the page.
 * More than one name: the first that is there ("Format CV", "Format again").
 * `near`: only inside this part of the page.
 */
export type Target = { role: TargetRole; name: string | readonly string[]; near?: string };

export type Step = {
  /** What Bola says there. */
  say: string;
  /** What Bola flies to; none: the middle of the screen. */
  at?: Target;
  /** Bola opens it by itself and goes on. Only for what opens something (a page, a tab, a form), never what sends, saves or deletes. */
  press?: true;
  /** Passed by when it is not there: some screens ask one more thing than others. */
  maybe?: true | "phone";
  /** The person opens a record of their choice; Bola waits for its page, then goes on. */
  pick?: RecordKind;
  /** The page this step leads to: passed by when it is open already. */
  opens?: string;
  /** The page of the record's own this step leads to (its call page: "screening"): passed by, and no record asked for, when it is open already. */
  into?: string;
  /** Said when it is not on the page. */
  missing?: string;
};

export type RecordKind = "candidate" | "job" | "company" | "contact";

export type Tour = {
  id: string;
  /** As in "How to …", shown in the chat. */
  title: string;
  steps: Step[];
  /** "Open the calendar": the way there without stopping to read each step, and Bola goes home by itself. */
  quick?: true;
  /** The question has a word this tutorial says nothing of ("add a CV for an existing candidate"): the AI answers when it is on, with this to press under it. */
  unsure?: true;
};

/** What only a list's table has, asked for in its other look: the table is opened first (passed by when it is open). */
export const tableFirst = (what: string, other: "CVs" | "Details" = "CVs"): Step => ({
  at: { role: "button", name: "Table", near: ".in-cvs" }, press: true, maybe: true, say: `${what} over the table, so I open that. ${other}, beside it, brings you back.`,
});

/** The way to a page from wherever the person is (through the menu, on a phone too), in the middle of a tutorial; say: instead of "… is in the menu at the top." */
export type Way = { way: `#/${string}`; say: string };

/** A tutorial as written (tours.ts): where it happens, what it answers, and who can do it. */
export type WrittenTour = Omit<Tour, "steps"> & {
  steps: readonly (Step | Way)[];
  /** The record's page or the list page it happens on; none: wherever they are. */
  on?: RecordKind | `#/${string}`;
  /** Needed to do it (all of them). */
  needs?: readonly Permission[];
  /** Every group has a word (or words) in the question. */
  words: readonly (readonly string[])[];
  /** Any of these in the question: it asks something else. */
  not?: readonly string[];
};
