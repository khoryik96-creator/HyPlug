// A job ad's text split into the boxes the careers page shows (1.110.0): one
// per heading the ad has, the skills as chips, and a line to preview it by.
// The text stays plain: nothing in an ad becomes HTML.
import { headingOf } from "./components/AdText";
import { regionName } from "./labels";

export type AdBlock = { kind: "paragraph"; lines: string[] } | { kind: "bullets"; items: string[] };
/** A box on the ad's page; the text before any heading has none. */
export type AdSection = { heading: string | null; blocks: AdBlock[] };

const SKILLS = String.raw`tech stack|skills(?: and tools)?|key skills|technical skills|tools(?: and technologies)?|technologies`;
/** Headings an ad has on a line of their own, as the blind rewrite writes them ("About our client"). */
const KNOWN = new RegExp(String.raw`^(?:about (?:our|the) (?:client|company|role|job|team)|about us|the role|role overview|overview|`
  + String.raw`what you(?:'|’)?ll do|what you will do|what you(?:'|’)?ll need|what you need(?: to succeed)?|what you bring|who you are|`
  + String.raw`what we(?:'|’)?re looking for|(?:key )?responsibilities|requirements|qualifications|nice to have|good to have|`
  + String.raw`why join(?: us)?|what we offer|benefits|perks|how to apply|${SKILLS})\s*:?$`, "i");
const SKILLS_HEADING = new RegExp(`^(?:${SKILLS})$`, "i");
const SKILLS_LINE = new RegExp(`^(?:${SKILLS})\\s*:\\s*(.+)$`, "i");
const BULLET = /^[-•*]\s+/;

/** A skill short enough for a chip: "T-SQL", not a sentence. */
const chip = (item: string) => item.length > 0 && item.length <= 40 && !/[.!?]$/.test(item);

/** The heading on line i, if it is one: "## Pay", "**Pay**", "About our client", or "Perks you get:" before a list. */
function headingAt(lines: string[], i: number): string | null {
  const line = lines[i] ?? "";
  const marked = headingOf(line);
  if (marked) return marked.replace(/:$/, "").trim();
  if (KNOWN.test(line)) return line.replace(/:$/, "").trim();
  const next = lines.slice(i + 1).find((l) => l !== "");
  // A point ending in a colon ("• Key skills:") stays a point.
  if (!BULLET.test(line) && /^[^.!?:]{2,48}:$/.test(line) && line.split(/\s+/).length <= 6 && next !== undefined && BULLET.test(next)) return line.slice(0, -1).trim();
  return null;
}

/** "Tech stack: Sybase ASE, T-SQL" as its skills; null for a line that is not one. */
function skillsLine(line: string): string[] | null {
  const list = SKILLS_LINE.exec(line)?.[1];
  if (!list) return null;
  const items = list.split(/\s*[,;·]\s*/).map((s) => s.trim()).filter(Boolean);
  return items.length >= 2 && items.every(chip) ? items : null;
}

export function adSections(text: string): { skills: string[]; sections: AdSection[] } {
  const lines = text.split("\n").map((l) => l.trim());
  const skills: string[] = [];
  const all: AdSection[] = [];
  let current: AdSection = { heading: null, blocks: [] };
  let afterBreak = true; // a blank line (or a heading) starts a new paragraph
  lines.forEach((line, i) => {
    if (!line) { afterBreak = true; return; }
    const heading = headingAt(lines, i);
    if (heading) {
      all.push(current);
      current = { heading, blocks: [] };
      afterBreak = true;
      return;
    }
    const stack = skillsLine(line);
    if (stack) { skills.push(...stack); afterBreak = true; return; }
    const last = current.blocks.at(-1);
    const bullet = BULLET.exec(line);
    if (bullet) {
      const item = line.slice(bullet[0].length);
      if (last?.kind === "bullets") last.items.push(item);
      else current.blocks.push({ kind: "bullets", items: [item] });
    } else if (last?.kind === "paragraph" && !afterBreak) last.lines.push(line);
    else current.blocks.push({ kind: "paragraph", lines: [line] });
    afterBreak = false;
  });
  all.push(current);
  const sections = all.filter((s) => {
    if (s.blocks.length === 0) return false;
    const items = s.blocks.flatMap((b) => (b.kind === "bullets" ? b.items : []));
    const onlyChips = s.blocks.every((b) => b.kind === "bullets") && items.every(chip);
    if (s.heading && SKILLS_HEADING.test(s.heading) && onlyChips) { skills.push(...items); return false; }
    return true;
  });
  return { skills: [...new Set(skills)], sections };
}

/** The ad's first paragraph (or first point), without bold marks: the job list's preview. */
export function adPreview(text: string): string {
  const blocks = adSections(text).sections.flatMap((s) => s.blocks);
  const first = blocks.find((b) => b.kind === "paragraph") ?? blocks[0];
  const words = !first ? "" : first.kind === "paragraph" ? first.lines.join(" ") : (first.items[0] ?? "");
  return words.replace(/\*\*/g, "");
}

/** A country as visitors read it: "Malaysia", without the code the app shows. */
export const countryWords = (code: string) => regionName(code) ?? code;
