// The styles a paste may keep (pasteHtml): which, on which element, and only
// values that draw. A signature's paste (look) keeps its fonts, colours and
// the lines drawn above and below its words too; the server's cleaning
// (emails/html.go) allows all that is kept here.

// Each side's line as well as the shorthand (1.228.1): Outlook keeps a table's lines that way.
const SIDES = ["border-top", "border-right", "border-bottom", "border-left", "border-color", "border-style", "border-width"];
const TABLE_STYLES = ["border", ...SIDES, "border-collapse", "background-color", "width"];
const CELL_STYLES = ["border", ...SIDES, "padding", "width", "text-align", "vertical-align", "background-color", "font-weight", "font-style", "text-decoration"];
const TEXT_STYLES = ["text-align", "font-weight", "font-style", "text-decoration"];
const STYLES: Record<string, string[]> = { TABLE: TABLE_STYLES, TD: CELL_STYLES, TH: CELL_STYLES };

const FONT_STYLES = ["color", "background-color", "font-family", "font-size", "line-height"];
const LOOK_STYLES = [...FONT_STYLES, "margin-left", "padding-left"];
const LINES = ["border-top", "border-bottom"];
const LOOK: Record<string, string[]> = {
  TABLE: [...TABLE_STYLES, ...TEXT_STYLES, ...FONT_STYLES, "margin-left"], TD: [...CELL_STYLES, ...FONT_STYLES], TH: [...CELL_STYLES, ...FONT_STYLES],
  P: [...LINES, ...TEXT_STYLES, ...LOOK_STYLES], DIV: [...LINES, ...TEXT_STYLES, ...LOOK_STYLES], HR: ["border", "border-top", "color"],
};

/** A style value that only draws: lengths, words, colours (rgb()/#hex); never url(), expression() or var(). */
const SAFE_VALUE = /^(?:[#\w.%\s,-]|(?:rgba?|hsla?)\([\d\s.,%/]+\))+$/i;
/** A table's width: only as a part of the message's (1.262.0); one in pixels was made for another window. */
export const PART = /^(?:100|[1-9]?\d(?:\.\d+)?)%$/;
/** A colour on its own, as `background:` often carries it (taken as background-color). */
export const COLOUR = /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?)\([\d\s.,%/]+\)|[a-z]+)$/i;

export const ZERO = /^0(?:\.0*)?(?:px|pt|em|rem|cm|mm|in|%)?\s*(?:!important)?$/i;

/** The declarations of a style attribute, by property (lower case). */
export function declarations(style: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of style.split(";")) {
    const at = part.indexOf(":");
    if (at > 0) out.set(part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim());
  }
  return out;
}

/** Outlook's and Word's system colours, which the server does not take (their lines would be lost when saved): as drawn. */
export const systemColours = (value: string) => value
  .replace(/\b(?:windowtext|windowframe|buttontext|captiontext|menutext|infotext|auto)\b/gi, "black")
  .replace(/\b(?:window|buttonface|threedface)\b/gi, "white");

/** The styles kept on an element of this kind: only the allowed ones, with values that only draw. */
export function keptStyle(tag: string, style: string, look: boolean): string {
  const allowed = new Set(look ? LOOK[tag] ?? [...TEXT_STYLES, ...LOOK_STYLES] : STYLES[tag] ?? TEXT_STYLES);
  const d = declarations(style);
  const background = d.get("background");
  if (!d.has("background-color") && background && COLOUR.test(background)) d.set("background-color", background);
  const kept: string[] = [];
  for (const name of allowed) {
    let value = d.get(name)?.replace(/\s*!important$/i, "");
    if (name === "font-family") value = value?.replace(/["']/g, ""); // "Segoe UI" is a name without its quotes too
    const longest = look && name === "font-family" ? 200 : 80; // a web signature's font, with all it falls back on
    if (tag === "TABLE" && name === "width" && !PART.test(value ?? "")) continue;
    if (value && value.length <= longest && SAFE_VALUE.test(value)) kept.push(`${name}: ${name === "border" || name === "background-color" ? systemColours(value) : value}`);
  }
  return kept.join("; ");
}
