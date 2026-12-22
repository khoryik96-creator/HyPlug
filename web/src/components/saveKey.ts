// The name a call's form gives the call it saves (1.253.18), kept with its
// draft: sent with every try at saving it, so the server keeps the call once
// even when its answer never came, or the page was reloaded meanwhile.
import { ApiError, UnclearError } from "../api/client";

const KEY = /^[0-9a-zA-Z-]{16,64}$/;

/** A name no other call has. */
export const newSaveKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/** The name kept in a draft (undefined: none, or not one). */
export const savedKey = (v: unknown) => (typeof v === "string" && KEY.test(v) ? v : undefined);

/** A save whose answer never came: the server may have kept the call. */
export const NO_ANSWER = "HyPlug did not answer, so this may be saved already. What you typed is still here: press Save again, and it is saved only once.";

/** Whether an error leaves it open if the server kept the call (the connection dropped, a gateway gave up). */
export const isUnclear = (e: unknown) => e instanceof TypeError || e instanceof UnclearError;

/** Whether the call is, or may be, on the record though its save failed: what the record lists is read again. */
export const mayBeSaved = (e: unknown) => e instanceof NoAnswer || (e instanceof ApiError && e.code === "CALL_SAVED_ALREADY");

export class NoAnswer extends Error {
  constructor(cause: unknown) {
    super(NO_ANSWER, { cause });
    this.name = "NoAnswer";
  }
}
