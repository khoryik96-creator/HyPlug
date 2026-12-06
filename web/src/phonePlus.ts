// A phone number typed without its "+" (1.124.0): 919860470944 is +91 98604
// 70944. Digits that may be a whole international number (11 or more, not
// starting with 0, which a local number does, nor 1: an 11-digit Chinese
// mobile, a toll-free 1800 number) get their "+" when the box is left, where
// the server reads them so: it reads a number as a local one of the agency's
// country first (HP_DEFAULT_PHONE_REGION), so in Indonesia 812 3456 7890 is a
// mobile there, not a number in Japan. A local number (012-345 6789, 9123
// 4567) is left as typed.
import { api, unwrap } from "./api/client";

/** The number with its "+" when it may be a whole international number without it; otherwise as typed. */
export function withPlus(typed: string): string {
  const t = typed.trim();
  if (!/^[\d\s\-().]+$/.test(t)) return typed;
  const digits = t.replace(/\D/g, "");
  if (digits.length < 11 || digits.length > 15 || /^[01]/.test(digits)) return typed;
  return `+${t.replace(/^\(\s*(\d+)\s*\)/, "$1").replace(/^[\s(]+/, "")}`; // "(60) 12…": the code without its brackets
}

/** Whether the server reads the number typed as its own digits with a "+" in front (as a candidate's phone is saved). */
async function readWithPlus(typed: string): Promise<boolean> {
  const read = unwrap(await api.GET("/v1/candidates/phone-reading", { params: { query: { number: typed.trim() } } }));
  return read.e164 === `+${typed.replace(/\D/g, "")}`;
}

/** A phone box's extras: a phone keypad, and the "+" put in when it is left (where the server reads it so). */
export function phoneBox(put: (value: string) => void) {
  return {
    inputMode: "tel" as const,
    onBlur: (e: { currentTarget: HTMLInputElement }) => {
      const box = e.currentTarget;
      const value = box.value;
      const fixed = withPlus(value);
      if (fixed === value) return;
      // Put in unless typed on meanwhile; not read (offline, say): left as typed, for the server to read when saved.
      readWithPlus(value).then((plus) => { if (plus && box.value === value) put(fixed); }, () => undefined);
    },
  };
}
