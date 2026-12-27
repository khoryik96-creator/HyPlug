/** The most a boolean search given to mark words may hold, in characters and in words (the API's limits). */
const MOST = 1000, MOST_WORDS = 50;

/**
 * The words typed in the search box, with a boolean search's when there is
 * one, as the one boolean search whose words are marked in a CV: any of them,
 * those of several words ("node js") kept together. With nothing to add, the
 * boolean search as it is. Words past the limits are left unmarked.
 */
export function wordsToMark(boolean: string, terms: readonly string[]): string {
  const known = wordsIn(boolean);
  const said = new Set(known);
  const parts = boolean ? [`(${boolean})`] : [];
  let length = parts.join("").length, count = known.length;
  for (const term of terms) {
    const words = plain(term);
    if (words === "" || said.has(words)) continue;
    const part = /^[\p{L}\p{N}]+$/u.test(term) && !RULE.test(term) ? term : `"${term.replace(/["“”]/g, " ").trim()}"`;
    if (count === MOST_WORDS || length + part.length + 4 > MOST) break;
    said.add(words);
    parts.push(part);
    length += part.length + 4;
    count += 1;
  }
  return count === known.length ? boolean : parts.join(" OR ");
}

const RULE = /^(and|or|not|&{1,2}|\|{1,2}|!|near(\/\d+)?|w\/\d+)$/i;
/** A word, or several kept together, without what the search does not read: "node.js" is "node js". */
const plain = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).join(" ");

/** The words a boolean search looks for, each as often as it is there; words in quotes are one. */
function wordsIn(boolean: string): string[] {
  return [...boolean.matchAll(/["“”]([^"“”]*)["“”]|[^\s(),"“”]+/gu)]
    .map(([all, quoted]) => (quoted === undefined && RULE.test(all) ? "" : plain(quoted ?? all)))
    .filter(Boolean);
}
