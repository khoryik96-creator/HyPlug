// A phone number typed without its "+" (1.124.0): 919860470944 is +91 98604
// 70944. Digits that can only be a whole international number (11 or more,
// not starting with 0, which a local number does, nor 1: an 11-digit Chinese
// mobile, a toll-free 1800 number) get their "+" when the box is left; a
// local number (012-345 6789, 9123 4567) is left as typed. As the server does.

/** The number with its "+" when it is plainly international without it; otherwise as typed. */
export function withPlus(typed: string): string {
  const t = typed.trim();
  if (!/^[\d\s\-().]+$/.test(t)) return typed;
  const digits = t.replace(/\D/g, "");
  if (digits.length < 11 || digits.length > 15 || /^[01]/.test(digits)) return typed;
  return `+${t.replace(/^\(\s*(\d+)\s*\)/, "$1").replace(/^[\s(]+/, "")}`; // "(60) 12…": the code without its brackets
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
