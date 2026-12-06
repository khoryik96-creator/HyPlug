// A phone number typed without its "+" (1.124.0): 919860470944 is +91 98604
// 70944. Digits that may be a whole international number (11 or more, not
// starting with 0, which a local number does, nor 1: an 11-digit Chinese
// mobile, a toll-free 1800 number) get their "+" when the box is left, where
// the server reads them so: it reads a number as a local one of the agency's
// country first (HP_DEFAULT_PHONE_REGION), so in Indonesia 812 3456 7890 is a
// mobile there, not a number in Japan. A local number (012-345 6789, 9123
// 4567) is left as typed. Contacts and companies save a phone as sent, so
// their forms put the "+" in when saved too, waiting for a reading still on
// its way (phonesRead); the server puts a candidate's in itself.
import { api, unwrap } from "./api/client";

/** The number with its "+" when it may be a whole international number without it; otherwise as typed. */
export function withPlus(typed: string): string {
  const t = typed.trim();
  if (!/^[\d\s\-().]+$/.test(t)) return typed;
  const digits = t.replace(/\D/g, "");
  if (digits.length < 11 || digits.length > 15 || /^[01]/.test(digits)) return typed;
  return `+${t.replace(/^\(\s*(\d+)\s*\)/, "$1").replace(/^[\s(]+/, "")}`; // "(60) 12…": the code without its brackets
}

/** Readings asked for and not answered yet, by number: a form saved meanwhile waits for its box's. */
const reading = new Map<string, Promise<boolean>>();

/** Whether the server reads the number typed as its own digits with a "+" in front (as a candidate's phone is
 *  saved); not when it cannot be asked (offline, say): left as typed then, for the server to read when saved. */
function readWithPlus(typed: string): Promise<boolean> {
  const number = typed.trim();
  const asked = reading.get(number);
  if (asked) return asked;
  const read = api.GET("/v1/candidates/phone-reading", { params: { query: { number } } })
    // A trunk 0 in brackets after the country code ("44 (0)20 …") is not dialled from abroad.
    .then((res) => unwrap(res).e164 === `+${number.replace(/\(\s*0\s*\)/, "").replace(/\D/g, "")}`)
    .catch(() => false)
    .finally(() => { reading.delete(number); });
  reading.set(number, read);
  return read;
}

/** The number with its "+" where it may be a whole international number without it and the server reads it so; otherwise as typed. */
export async function withPlusRead(typed: string): Promise<string> {
  const fixed = withPlus(typed);
  return fixed !== typed && await readWithPlus(typed) ? fixed : typed;
}

/**
 * A form's phones as they are saved: each typed since it opened gets its "+"
 * where the server reads it so. Contacts and companies save a phone as sent,
 * so Save pressed straight from a box (leaving it, then the click) waits for
 * the reading leaving it asked for, rather than sending the number without
 * its "+". A phone left as it was opened is sent as it was, unless its box
 * was just left and is being read.
 */
export async function phonesRead<K extends string, F extends Record<K, string>>(form: F, opened: F, keys: readonly K[]): Promise<F> {
  const read = await Promise.all(keys.map(async (k) => (
    form[k] !== opened[k] || reading.has(form[k].trim()) ? withPlusRead(form[k]) : form[k])));
  return { ...form, ...Object.fromEntries(keys.map((k, i) => [k, read[i]])) };
}

/** A phone box's extras: a phone keypad, and the "+" put in when it is left (where the server reads it so). */
export function phoneBox(put: (value: string) => void) {
  return {
    inputMode: "tel" as const,
    onBlur: (e: { currentTarget: HTMLInputElement }) => {
      const box = e.currentTarget;
      const value = box.value;
      if (withPlus(value) === value) return;
      void withPlusRead(value).then((read) => { if (read !== value && box.value === value) put(read); }); // unless typed on meanwhile
    },
  };
}
