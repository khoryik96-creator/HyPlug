// How a signature looks where it was copied from, written as each
// element's own style before pasteHtml goes through it: what the style blocks
// say, what an older page says in attributes (a cell's bgcolor and valign, a
// table's cellpadding, a font's size, a rule's colour), and each line and each
// cell's spacing in the one way the server's cleaning takes. What of it stays
// is pasteStyles' to say.
import { styleRules } from "./pasteRules";
import { COLOUR, declarations, systemColours, ZERO } from "./pasteStyles";

type Styles = Map<string, string>;
const XHTML = "http://www.w3.org/1999/xhtml";
const SIDES = ["top", "right", "bottom", "left"] as const;
const HEADINGS: Record<string, string> = { H1: "2em", H2: "1.5em", H3: "1.17em", H4: "1em", H5: ".83em", H6: ".67em" };
const FONT_SIZES = ["10px", "13px", "16px", "18px", "24px", "32px", "48px"]; // <font size="1"> to 7
const FONT = /^((?:(?:italic|oblique|normal|small-caps|bold|bolder|lighter|[1-9]00)\s+)*)([\d.]+(?:px|pt|em|rem|%)|(?:xx?-)?(?:small|large)|medium)(?:\s*\/\s*([\d.]+(?:px|pt|em|%)?|normal))?\s+(.+)$/i;

/** A value's words, a colour with spaces in it one of them. */
const wordsOf = (value: string) => value.replace(/\s*!important$/i, "").match(/[^\s(]+(?:\([^)]*\))?/g) ?? [];
/** One value to four, as its top, right, bottom and left. */
const four = (value: string) => {
  const [top = "", right = top, bottom = top, left = right] = wordsOf(value);
  return [top, right, bottom, left];
};
/** A length in pixels, when it is one. */
function pixels(value: string | null | undefined): number | undefined {
  const m = /^\s*([\d.]+)(px|pt)?\s*(?:!important)?$/i.exec(value ?? "");
  return m ? Number(m[1]) * (m[2]?.toLowerCase() === "pt" ? 4 / 3 : 1) : undefined;
}

/** Adds what comes later: it wins, but over what is marked important; a shorthand sets its sides anew. */
function put(d: Styles, name: string, value: string): void {
  if (/!important$/i.test(d.get(name) ?? "") && !/!important$/i.test(value)) return;
  const font = name === "font" ? FONT.exec(value.replace(/\s*!important$/i, "")) : null;
  if (font) {
    const [, words = "", size = "", height = "normal", family = ""] = font;
    put(d, "font-style", /italic|oblique/i.exec(words)?.[0] ?? "normal");
    put(d, "font-weight", /bold(?:er)?|lighter|[1-9]00/i.exec(words)?.[0] ?? "normal");
    put(d, "font-size", size);
    put(d, "line-height", height);
    put(d, "font-family", family);
    return;
  }
  if (/^(?:margin|padding|background)$/.test(name)) [...d.keys()].filter((k) => k.startsWith(`${name}-`)).forEach((k) => d.delete(k));
  d.delete(name); // last in order too: borders() goes by it
  d.set(name, value);
}

/** What the element says in attributes, and a heading by being one: the least of what is said of it. */
function hints(el: Element): [string, string][] {
  const attr = (name: string) => el.getAttribute(name)?.trim() ?? "";
  const colour = (name: string) => attr(name).replace(/^(?=(?:[0-9a-f]{3}|[0-9a-f]{6})$)/i, "#");
  const out: [string, string][] = [];
  const tag = el.tagName;
  if (/^(?:TABLE|THEAD|TBODY|TFOOT|TR|TD|TH)$/.test(tag)) out.push(["background-color", colour("bgcolor")], ["vertical-align", attr("valign").toLowerCase()]);
  if (tag === "TABLE" && attr("cellspacing") === "0") out.push(["border-collapse", "collapse"]);
  if (tag === "FONT") {
    const size = attr("size"), nth = Number(size) + (/^[+-]/.test(size) ? 3 : 0);
    out.push(["color", colour("color")], ["font-family", attr("face")], ["font-size", size ? FONT_SIZES[Math.min(7, Math.max(1, nth)) - 1] ?? "" : ""]);
  }
  if (tag === "HR") out.push(["color", colour("color") || (el.hasAttribute("noshade") ? "gray" : "")]);
  if (HEADINGS[tag]) out.push(["font-size", HEADINGS[tag]], ["font-weight", "bold"]);
  return out.filter(([, value]) => value !== "");
}

type Line = { width: string; style: string; color: string };
const drawn = (l: Line | undefined): l is Line => l !== undefined && !/^(?:none|hidden|initial|unset|inherit|)$/i.test(l.style) && !ZERO.test(l.width) && l.color !== "transparent";
const asText = (l: Line) => [l.width, l.style, l.color].filter(Boolean).join(" ");
const sameAs = (a: Line) => (b: Line) => asText(a) === asText(b);

/** The line on each side, however it was written (border, border-top, border-width: 0 3px 0 0, ...); all of it taken off `d`. */
function borders(d: Styles): Line[] {
  const lines: Line[] = SIDES.map(() => ({ width: "", style: "none", color: "" }));
  const colour = (word: string) => (/^(?:currentcolor|initial|inherit|unset)$/i.test(word) ? "" : systemColours(word));
  for (const [name, value] of [...d]) {
    const m = /^border(?:-(top|right|bottom|left))?(?:-(width|style|color))?$/.exec(name);
    if (!m) continue;
    d.delete(name);
    SIDES.forEach((side, i) => {
      const line = lines[i];
      if (!line || (m[1] && m[1] !== side)) return;
      const only = m[2] as keyof Line | undefined;
      if (only) line[only] = only === "color" ? colour(four(value)[i] ?? "") : four(value)[i] ?? "";
      else {
        Object.assign(line, { width: "", style: "none", color: "" });
        for (const word of wordsOf(value)) {
          if (/^(?:[\d.]+[a-z]*|thin|medium|thick)$/i.test(word)) line.width = word;
          else if (/^(?:none|hidden|solid|dotted|dashed|double|groove|ridge|inset|outset)$/i.test(word)) line.style = word;
          else line.color = colour(word);
        }
      }
    });
  }
  return lines;
}

const backgroundOf = (d: Styles) => [d.get("background-color"), d.get("background")]
  .map((v) => v?.replace(/\s*!important$/i, "") ?? "").find((v) => COLOUR.test(v) && !/^(?:transparent|none|initial|inherit)$/i.test(v));

/** A rule: one line of its colour (its colour alone too, which is what Outlook on Windows goes by); the browser's own when it says none. */
function rule(el: Element, d: Styles): void {
  const framed = !["border", "border-top", "border-style", "border-width"].some((n) => d.has(n));
  const frame = d.get("border-color"), text = d.get("color"), background = backgroundOf(d);
  const [top, , bottom] = borders(d);
  const line = [top, bottom].find(drawn);
  const thick = pixels(d.get("height")) ?? pixels(el.getAttribute("size"));
  if (d.get("display")?.startsWith("none")) return; // hidden where it was copied from: left out with what else is
  const filled = framed && !d.has("height") ? undefined : background; // a rule keeps its own frame: its background is not seen
  const colour = line?.color || filled || (framed ? frame ?? text : undefined);
  d.clear();
  if (!line && !colour) return;
  d.set("border", "none");
  d.set("border-top", line ? asText(line) : `${String(thick || (filled ? 1 : 2))}px solid ${colour ?? ""}`);
  if (colour) d.set("color", colour);
}

/** Nothing in it but its colour: a bar as high as it says (how web signatures draw a line), if alone across. */
function bar(el: Element, d: Styles): string | null {
  const height = pixels(d.get("height")) ?? pixels(el.getAttribute("height")) ?? 0;
  const across = el.tagName === "DIV" || el.parentElement?.children.length === 1;
  if (!across || height <= 0 || height > 20 || el.textContent.trim() || el.querySelector("img, table, hr")) return null;
  const colour = backgroundOf(d) ?? (el.tagName === "DIV" ? undefined : backgroundOf(declarations(el.parentElement?.getAttribute("style") ?? "")));
  return colour ? `${String(height)}px solid ${colour}` : null;
}

/** A cell's room as one padding: its own sides over the table's cellpadding (a browser's own 1px without). */
function cellRoom(el: Element, d: Styles): void {
  const table = /^\d{1,3}$/.exec(el.closest("table")?.getAttribute("cellpadding")?.trim() ?? "")?.[0];
  let sides = SIDES.map(() => (table === undefined ? "1px" : table === "0" ? "0" : `${table}px`));
  let said = table !== undefined;
  for (const [name, value] of [...d]) {
    const at = name === "padding" ? -1 : SIDES.findIndex((side) => name === `padding-${side}`);
    if (at < 0 && name !== "padding") continue;
    said = true;
    d.delete(name);
    sides = at < 0 ? four(value) : sides.map((was, i) => (i === at ? wordsOf(value)[0] ?? was : was));
  }
  if (said) d.set("padding", new Set(sides).size === 1 ? sides[0] ?? "" : sides.join(" "));
}

/** Its row's place up or down, when a cell says none of its own (the message keeps it on cells only). */
function cellPlace(el: Element, d: Styles): void {
  for (let up = el.parentElement; up && up.tagName !== "TABLE" && !d.has("vertical-align"); up = up.parentElement) {
    const place = declarations(up.getAttribute("style") ?? "").get("vertical-align");
    if (place) d.set("vertical-align", place);
  }
}

/**
 * Chrome writes the look of the page around a copy on its outermost elements
 * too: a white page is none of theirs (a white block in a dark mail app), nor
 * its black words a rule's colour.
 */
function notAround(el: Element, d: Styles): void {
  if (!d.has("-webkit-text-stroke-width")) return;
  if (d.get("background-color") === "rgb(255, 255, 255)") d.delete("background-color");
  if (el.tagName === "HR" && d.get("color") === "rgb(0, 0, 0)") d.delete("color");
}

/** Writes how everything in the copy looks as its own style (the copy is read once and thrown away). */
export function writeLook(source: Document): void {
  const said = styleRules(source);
  for (const el of source.body.querySelectorAll("*")) { // a row before its cells
    if (el.namespaceURI !== XHTML) continue;
    const d: Styles = new Map();
    const layers = [hints(el), ...said(el), declarations(el.getAttribute("style") ?? "")];
    for (const layer of layers) for (const [name, value] of layer) put(d, name, value);
    for (const name of ["color", "background-color"]) if (d.has(name)) d.set(name, systemColours(d.get(name) ?? ""));
    notAround(el, d);
    if (el.tagName === "HR") rule(el, d);
    else if (el.tagName !== "IMG") {
      const cell = /^T[DH]$/.test(el.tagName), lines = borders(d);
      const [top, right, bottom, left] = lines;
      if (cell) { cellRoom(el, d); cellPlace(el, d); }
      if (el.tagName === "TABLE" && ZERO.test(d.get("border-spacing") ?? "") && !d.has("border-collapse")) d.set("border-collapse", "collapse");
      const line = cell || el.tagName === "DIV" ? bar(el, d) : null;
      if (line) {
        for (const name of ["background", "background-color"]) d.delete(name);
        d.set("border-top", line);
        if (cell) for (const name of ["padding", "font-size", "line-height"]) d.set(name, "0");
      } else if (cell || el.tagName === "TABLE") {
        if (drawn(top) && lines.every(sameAs(top))) d.set("border", asText(top));
        else lines.forEach((l, i) => { if (drawn(l)) d.set(`border-${SIDES[i] ?? ""}`, asText(l)); });
      } else if (!drawn(left) && !drawn(right)) { // a line above or below; a frame around words is not kept
        if (drawn(top)) d.set("border-top", asText(top));
        if (drawn(bottom)) d.set("border-bottom", asText(bottom));
      }
    }
    if (d.size > 0) el.setAttribute("style", [...d].map(([name, value]) => `${name}: ${value}`).join("; "));
    else el.removeAttribute("style");
  }
}

/** Next to no room above or below: nearer to a line than to a paragraph's own blank line. */
const close = (value: string | undefined) => value !== undefined && (ZERO.test(value) || (pixels(value) ?? 99) <= 6);

/** A paragraph or heading without room around it, as Outlook's and Word's are: a line here, or a signature's lines would stand far apart. */
export function tight(el: Element): boolean {
  if (!/^(?:P|H[1-6])$/.test(el.tagName)) return false;
  if (/(?:^|\s)Mso(?:Normal|NoSpacing|PlainText|AutoSig)\b/.test(el.getAttribute("class") ?? "")) return true;
  const d = declarations(el.getAttribute("style") ?? "");
  const [top, , bottom] = d.has("margin") ? four(d.get("margin") ?? "") : [];
  return close(d.get("margin-top") ?? top) && close(d.get("margin-bottom") ?? bottom);
}
