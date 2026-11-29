// How a CV snippet that shares a job's words is shown: the words marked,
// contact details left out (they are on the profile).
import type { ReactNode } from "react";

/** A snippet with the job's words, sent marked [[like this]], highlighted. */
export function Highlighted({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const re = /\[\[(.*?)\]\]/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    parts.push(text.slice(last, m.index), <mark key={m.index}>{m[1]}</mark>);
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

/** The job's words a snippet shares, once each, in the order they come. */
export function matchedWords(snippet: string): string[] {
  const seen = new Map<string, string>();
  for (const m of snippet.matchAll(/\[\[(.*?)\]\]/g)) {
    const word = m[1]?.trim() ?? "";
    if (word.length > 1 && !seen.has(word.toLowerCase())) seen.set(word.toLowerCase(), word);
  }
  return [...seen.values()];
}

/** Digits that read as a phone number: 9 or more, not just years ("2015 - 2018 2018 - 2020"). */
const isPhone = (m: string) =>
  m.replace(/\D/g, "").length >= 9 && !(m.match(/\d+/g) ?? []).every((g) => /^(19|20)\d\d$/.test(g));

/** A snippet without contact details (they are on the profile) and with tidy gaps. */
export function tidySnippet(snippet: string): string {
  return snippet
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, " ")
    .replace(/\(?\+?\d[\d\s()-]{7,}\d/g, (m) => (isPhone(m) ? " " : m))
    .replace(/[•▪◦●○]/g, "·")
    .replace(/\s{2,}/g, " ")
    .trim();
}
