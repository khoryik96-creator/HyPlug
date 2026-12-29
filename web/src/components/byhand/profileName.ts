// The name in a LinkedIn profile's link (linkedin.com/in/dana-lim-4b7a2191),
// when its words are plainly a name.
import { nameParts, NOT_NAMES } from "../contactLinkedin";

const capital = (w: string) => w.charAt(0).toLocaleUpperCase() + w.slice(1);

/**
 * "dana-lim-4b7a2191" is Dana Lim; "danalim", "dana-l" and "dana-lim-cpa" are
 * not plainly a name: both left empty, for the person to type.
 */
export function nameFromProfile(page: string): { firstName: string; lastName: string } {
  const none = { firstName: "", lastName: "" };
  let slug: string;
  try {
    slug = decodeURIComponent(/\/in\/([^/?#]+)/.exec(page)?.[1] ?? "").normalize("NFC");
  } catch {
    return none; // a broken %-code
  }
  const words = slug.toLowerCase().split("-").filter(Boolean);
  if (words.length > 1 && /\d/.test(words.at(-1) ?? "")) words.pop(); // the number LinkedIn adds
  // Two to five words of letters alone, each longer than an initial.
  if (words.length < 2 || words.length > 5 || !words.every((w) => /^[\p{L}\p{M}']{2,}$/u.test(w) && !NOT_NAMES.has(w))) return none;
  return nameParts(words.map(capital).join(" "));
}
