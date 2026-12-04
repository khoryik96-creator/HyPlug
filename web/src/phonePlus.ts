// A phone number typed without its "+" (1.124.0): 919860470944 is +91 98604
// 70944. Digits that can only be a whole international number (11 or more,
// not starting with 0, which a local number does) get their "+" when the box
// is left; a local number (012-345 6789, 9123 4567) is left as typed.

/** The number with its "+" when it is plainly international without it; otherwise as typed. */
export function withPlus(typed: string): string {
  const t = typed.trim();
  if (!/^[\d\s\-().]+$/.test(t)) return typed;
  const digits = t.replace(/\D/g, "");
  if (digits.length < 11 || digits.length > 15 || digits.startsWith("0")) return typed;
  return `+${t.replace(/^[\s(]+/, "")}`;
}

/** A phone box's extras: a phone keypad, and the "+" put in when it is left. */
export function phoneBox(put: (value: string) => void) {
  return {
    inputMode: "tel" as const,
    onBlur: (e: { currentTarget: HTMLInputElement }) => {
      const value = e.currentTarget.value;
      const fixed = withPlus(value);
      if (fixed !== value) put(fixed);
    },
  };
}
