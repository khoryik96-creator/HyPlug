/** The most a boolean search given to mark words may hold (the API's limit). */
const MOST = 1000;

/**
 * The words typed in the search box, with a boolean search's when there is
 * one, as the one boolean search whose words are marked in a CV: any of them,
 * those of several words ("node js") kept together. Words past the limit are
 * left unmarked.
 */
export function wordsToMark(boolean: string, terms: readonly string[]): string {
  const parts = boolean ? [`(${boolean})`] : [];
  let length = parts.join(" OR ").length;
  for (const term of terms) {
    const part = /^[\p{L}\p{N}]+$/u.test(term) && !/^(and|or|not|near)$/i.test(term) ? term : `"${term.replace(/["“”]/g, " ").trim()}"`;
    if (part === '""') continue;
    if (length + part.length + 4 > MOST) break;
    parts.push(part);
    length += part.length + 4;
  }
  return parts.join(" OR ");
}
