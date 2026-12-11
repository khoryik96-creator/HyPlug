// A phone number typed without its "+" (1.124.0): 919860470944 is +91 98604
// 70944, and 65 9123 4567 is +65 9123 4567 (1.176.3). Digits that may be a
// whole international number (10 or more, not starting with 0, which a local
// number does, nor 1: an 11-digit Chinese mobile, a toll-free 1800 number) get
// their "+" when the box is left, where the server reads them so: it reads a
// number as a local one of the agency's country first (HP_DEFAULT_PHONE_REGION),
// so in Indonesia 812 3456 7890 is a mobile there, not a number in Japan. A
// number of a country next door written as its people do (9123 4567 from
// Malaysia: Singapore's) gets that country's code (1.176.3). A local number
// (012-345 6789) is left as typed. Contacts and companies save a phone as sent,
// so their forms put the "+" in when saved too, waiting for a reading still on
// its way (phonesRead); the server puts a candidate's in itself.
import { api, unwrap } from "./api/client";

/** Digits alone (spaces, dashes, brackets), as a number missing its code may be: 8 to 15, not starting with 0 or 1. */
function mayLackCode(typed: string): boolean {
  const t = typed.trim();
  if (!/^[\d\s\-().]+$/.test(t)) return false;
  const digits = t.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 && !/^[01]/.test(digits);
}

/** The number with its "+" when it may be a whole international number without it; otherwise as typed. */
export function withPlus(typed: string): string {
  const t = typed.trim();
  if (!mayLackCode(t) || t.replace(/\D/g, "").length < 10) return typed;
  return `+${t.replace(/^\(\s*(\d+)\s*\)/, "$1").replace(/^[\s(]+/, "")}`; // "(60) 12…": the code without its brackets
}

/** Readings asked for and not answered yet, by number: a form saved meanwhile waits for its box's. */
const reading = new Map<string, Promise<string>>();

/**
 * The number as the server reads it (as a candidate's phone is saved): with its "+" where it reads the digits typed
 * so, with a next-door country's code where it reads a number there; as typed otherwise, or when it cannot be asked
 * (offline, say), for the server to read when saved.
 */
function read(typed: string): Promise<string> {
  const number = typed.trim();
  const asked = reading.get(number);
  if (asked) return asked;
  // A trunk 0 in brackets after the country code ("44 (0)20 …") is not dialled from abroad.
  const digits = number.replace(/\(\s*0\s*\)/, "").replace(/\D/g, "");
  const answer = api.GET("/v1/candidates/phone-reading", { params: { query: { number } } })
    .then((res) => {
      const { e164, nextDoor } = unwrap(res);
      if (!e164) return typed;
      if (e164 === `+${digits}`) return withPlus(typed);
      if (nextDoor && e164.endsWith(digits)) return `${e164.slice(0, e164.length - digits.length)} ${number}`; // "+65 9123 4567"
      return typed;
    })
    .catch(() => typed)
    .finally(() => { reading.delete(number); });
  reading.set(number, answer);
  return answer;
}

/** The number with its "+" (or next-door country code) where the server reads it so; otherwise as typed. */
export async function withPlusRead(typed: string): Promise<string> {
  return mayLackCode(typed) ? read(typed) : typed;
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
      void withPlusRead(value).then((read) => { if (read !== value && box.value === value) put(read); }); // unless typed on meanwhile
    },
  };
}
