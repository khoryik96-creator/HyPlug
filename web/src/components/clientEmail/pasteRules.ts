// What the style blocks of a copy say: Word and desktop Outlook keep
// a signature's font, size and colour there (p.MsoNormal {...}), not on its
// words. Only simple rules are read: an element, a class, both, or a:link,
// alone or in a list. What holds on some screens only (@media), Word's own
// (mso-) and everything else is left. The rules are only read here: what a
// message keeps of them is written on each element, through the same
// allowlist as its own style (pasteStyles).
import { declarations } from "./pasteStyles";

type Rule = { tag: string; classes: string[]; link: boolean; weight: number; says: Map<string, string> };

const SELECTOR = /^([a-z][a-z0-9]*)?((?:\.[a-z_-][\w-]*)*)(:link)?$/i;
const MOST = 2000; // rules read of one copy; Word writes a few hundred

function ruleOf(selector: string, says: Map<string, string>): Rule | null {
  const m = selector ? SELECTOR.exec(selector) : null;
  if (!m) return null;
  const tag = (m[1] ?? "").toLowerCase(), classes = (m[2] ?? "").split(".").filter(Boolean), link = m[3] !== undefined;
  if (link && tag !== "a") return null;
  return { tag, classes, link, weight: (classes.length + (link ? 1 : 0)) * 10 + (tag ? 1 : 0), says };
}

/** A style block's rules, in the order written. */
function rulesOf(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, " ").replace(/<!--|-->/g, " ");
  const out: Rule[] = [];
  let at = 0;
  while (at < text.length && out.length < MOST) {
    const open = text.indexOf("{", at);
    if (open < 0) break;
    const head = text.slice(at, open);
    let depth = 1, end = open + 1;
    for (; end < text.length && depth > 0; end += 1) depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0;
    const body = text.slice(open + 1, depth === 0 ? end - 1 : end);
    at = end;
    const selectors = head.slice(head.lastIndexOf(";") + 1).trim(); // after an @import, which ends there
    if (selectors.startsWith("@") || body.includes("{")) continue;
    const says = new Map([...declarations(body)].filter(([name]) => !name.startsWith("mso-")));
    for (const s of selectors.split(",")) {
      const rule = ruleOf(s.trim(), says);
      if (rule) out.push(rule);
    }
  }
  return out;
}

/** What the page's style blocks say of an element: a rule that picks it more exactly last, then the later. */
export function styleRules(source: Document): (el: Element) => Map<string, string>[] {
  const rules = [...source.querySelectorAll("style")]
    .filter((s) => /^(?:|all|screen)$/i.test(s.getAttribute("media")?.trim() ?? ""))
    .flatMap((s) => rulesOf(s.textContent))
    .sort((a, b) => a.weight - b.weight);
  return (el) => rules
    .filter((r) => (!r.tag || r.tag === el.localName) && (!r.link || el.hasAttribute("href")) && r.classes.every((c) => el.classList.contains(c)))
    .map((r) => r.says);
}
