// The contacts' buckets from Sort contacts (1.226.0), in words: Settings ›
// JobAdder import's Make live ticks them, and its Waiting list (1.253.0)
// lists the contacts of each.
import type { Schemas } from "../../api/client";

export type Bucket = Schemas["JobadderContactBucket"];

export const BUCKET: Record<Bucket, { label: string; hint: string }> = {
  keep: { label: "Keep", hint: "recent, a good work email, a real name" },
  check: { label: "Check", hint: "something to look at first: a shared mailbox, an odd name, a duplicate" },
  moved: { label: "Moved on", hint: "gave you jobs, but their email no longer works or they went quiet" },
  dead: { label: "Dead", hint: "no history with you, old or no usable email" },
};
export const BUCKETS = Object.keys(BUCKET) as Bucket[];
