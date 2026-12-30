// An email closed before it was sent is kept, as Outlook keeps it in Drafts
// (1.174.0): with the person's Outlook mailbox connected, it is saved there as
// a draft (Outlook › Drafts, to finish it later); otherwise, or when Outlook
// cannot take it, it is kept on this computer for this person and record, and
// comes back the next time they write from it.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, unwrap } from "../api/client";
import { getToken, signedInAs } from "../auth";
import { withoutCaretMarks } from "./clientEmail/richText";
import { addresses } from "./emailAddresses";
import { useMailbox } from "./MailDeliveryNotice";

export type Unsent = { to: string; cc: string; bcc: string; subject: string; html: string };

const PREFIX = "hyplug.email.unsent.";
// Outlook takes only whole addresses: anything half typed stays out of the draft.
const EMAIL = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]+$/;
export const wholeAddresses = (text: string) => addresses(text).filter((a) => EMAIL.test(a)).slice(0, 100);

/**
 * Where what is written about this is kept: a place of the person's own, so that
 * nobody else who signs in on this computer is shown it. Known from when its
 * window opens: one that signing out closes is still theirs.
 */
export function useKeptKey(about: string): string {
  const [who] = useState(() => signedInAs(getToken()));
  return who ? `${who}:${about}` : about;
}

/** Where it was kept before 1.306.1, which did not say whose it is: still brought back. */
const before = (key: string) => PREFIX + key.replace(/^[^:]+:usr_[^:]+:/, "");

/** The email kept on this computer there, if any. */
export function keptEmail(key: string): Unsent | null {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(PREFIX + key) ?? window.localStorage.getItem(before(key)) ?? "null");
    if (v && typeof v === "object" && ["to", "cc", "bcc", "subject", "html"].every((k) => typeof (v as Record<string, unknown>)[k] === "string")) {
      return v as Unsent;
    }
  } catch { /* only a convenience */ }
  return null;
}

/** Sent, or thrown away: nothing kept any more. */
export function forgetEmail(key: string) {
  try { [PREFIX + key, before(key)].forEach((k) => { window.localStorage.removeItem(k); }); } catch { /* only a convenience */ }
}

/** Keeps an email on this computer: it comes back the next time they write from there. */
export function keepHere(key: string, u: Unsent) {
  try { window.localStorage.setItem(PREFIX + key, JSON.stringify(u)); } catch { /* only a convenience */ }
}

/**
 * close() keeps the email (written: something was put in it) and then
 * closes: in Outlook's Drafts, else here. Closing an email with nothing
 * written just closes. kept says where the last one went.
 */
export function useKeepOnClose(key: string, written: boolean, unsent: () => Unsent, onClosed: () => void) {
  const mailbox = useMailbox();
  const client = useQueryClient();
  const keep = useMutation({
    mutationFn: async (): Promise<"outlook" | "here"> => {
      const u = unsent();
      // Closed before the mailbox was known (just opened): asked now, not guessed.
      const box = mailbox.data ?? (await mailbox.refetch()).data;
      if (box?.connected && box.provider === "microsoft") {
        try {
          unwrap(await api.POST("/v1/outlook/drafts", {
            body: { to: wholeAddresses(u.to), cc: wholeAddresses(u.cc), bcc: wholeAddresses(u.bcc), subject: u.subject.slice(0, 200), bodyHtml: withoutCaretMarks(u.html) },
          }));
          forgetEmail(key);
          void client.invalidateQueries({ queryKey: ["outlook", "list"] });
          return "outlook";
        } catch { /* kept here instead: never lost */ }
      }
      keepHere(key, u);
      return "here";
    },
    onSettled: () => { onClosed(); },
  });
  return {
    close: () => {
      if (keep.isPending) return;
      if (written) keep.mutate();
      else { forgetEmail(key); onClosed(); }
    },
    keeping: keep.isPending,
  };
}
