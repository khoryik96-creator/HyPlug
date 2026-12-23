// The pictures of a paste or a drop: files (a screenshot, a banner copied or
// dragged from a folder), pictures written into the HTML (data:), and those
// Outlook and Word copy along: their HTML only names a file on the person's
// computer, which no browser may open, and the picture itself is in the
// clipboard's RTF.
import { isPicture } from "./pictures";
import { type Look, pastedHtml } from "./pasteHtml";

/** How large a picture was shown, in px: `most` is its max-width (its own size, or its height's, no wider than that). */
type Shown = { width: number | undefined; height: number | undefined; most: number | undefined };

/** The message's HTML with each picture as `<img data-adding="k">`, and picture k. */
export type PastedPictures = { html: string; pictures: ({ key: string; blob: Blob; name: string } & Shown)[]; lost: number };

function bytesOf(data: string): Blob | null {
  const m = /^data:(image\/[\w.+-]+)(;[^,]*)?,([\s\S]*)$/i.exec(data);
  if (!m) return null;
  const [, type = "", params = "", body = ""] = m;
  try {
    const raw = /;\s*base64/i.test(params) ? atob(body.replace(/\s/g, "")) : decodeURIComponent(body);
    return new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: type.toLowerCase() });
  } catch {
    return null;
  }
}

/** The PNG and JPEG pictures of an RTF clipboard, in order (Word keeps each once more as a drawing: not taken). */
export function rtfPictures(rtf: string): Blob[] {
  const out: Blob[] = [];
  for (let at = rtf.indexOf("\\pict"); at >= 0; at = rtf.indexOf("\\pict", at + 5)) {
    // The group it is in, to its closing brace, groups inside it (\blipuid) left out.
    let depth = 0;
    let head = "";
    for (let i = at; i < rtf.length && depth >= 0; i += 1) {
      const c = rtf[i] ?? "";
      if (c === "{") depth += 1;
      else if (c === "}") {
        depth -= 1;
        head += "\n"; // Word's picture stands right after its {\*\blipuid}: never joined to the word before the group
      } else if (depth === 0) {
        const next = rtf.slice(i).search(/[{}]/); // whole runs at a time: a picture is millions of letters
        const end = next < 0 ? rtf.length : i + next;
        head += rtf.slice(i, end);
        i = end - 1;
      }
    }
    const type = /\\pngblip\b/.test(head) ? "image/png" : /\\jpegblip\b/.test(head) ? "image/jpeg" : null;
    if (!type) continue;
    const hex = /([0-9a-f\s]+)$/i.exec(head.replace(/\\[a-z]+-?\d* ?/gi, "\n"))?.[1]?.replace(/\s/g, "") ?? "";
    if (hex.length < 16) continue;
    const bytes = new Uint8Array(hex.length >> 1);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    out.push(new Blob([bytes], { type }));
  }
  return out;
}

const PX: Record<string, number> = { px: 1, pt: 4 / 3, rem: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };

/** The size of its letters, in px: what an em is. */
const letters = (el: Element | null): number => (el ? styled(el, "font-size") ?? letters(el.parentElement) : 16);

/** A length its style sets, in px; undefined for none, or one that depends on what is around it (%, auto). */
function styled(el: Element, name: string): number | undefined {
  const length = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([\\d.]+)\\s*(px|pt|r?em|in|cm|mm)?\\s*(?:!\\s*important\\s*)?(?=;|$)`, "gi");
  const [, value, unit = "px"] = [...(el.getAttribute("style") ?? "").matchAll(length)].at(-1) ?? [];
  if (value === undefined) return undefined;
  const one = PX[unit.toLowerCase()] ?? letters(name === "font-size" ? el.parentElement : el);
  return Number(value) * one || undefined;
}

/** How large it is shown where it was copied from: its style first, as a browser does, then its attributes. */
function shownAs(img: Element): Shown {
  const size = (name: "width" | "height") => {
    const own = styled(img, name);
    if (own || new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*auto`, "i").test(img.getAttribute("style") ?? "")) return own;
    return Number(/^\s*([\d.]+)(?:px)?\s*$/.exec(img.getAttribute(name) ?? "")?.[1]) || undefined;
  };
  const width = size("width");
  const most = styled(img, "max-width");
  return { width: width && Math.max(1, Math.round(Math.min(width, most ?? width))), height: size("height"), most };
}

const sides = (img: Element) => [img.getAttribute("width"), img.getAttribute("height")].filter((v) => v !== null);
const barely = (side: string) => /^\s*[012]\s*(?:px)?\s*$/.test(side);
/** A dot that only tells the sender the email was read, not a picture anyone sees. */
const dot = (img: Element) => sides(img).length > 0 && sides(img).every(barely);
/** One side of it next to nothing: a line drawn with a picture, or an unseen spacer (nothing to say when it could not be copied). */
const thin = (img: Element) => sides(img).some(barely);

let keys = 0;
const newKey = () => { keys += 1; return `p${String(keys)}`; };
const placeholder = (key: string) => `<img data-adding="${key}" alt="">`;

/** What a paste or a drop holds, for an editor that takes pictures; null when there is nothing in it for it. */
export function pastedPictures(data: DataTransfer): PastedPictures | null {
  const files = [...data.files].filter(isPicture);
  const html = data.getData("text/html");
  const source = html.trim() ? new DOMParser().parseFromString(html, "text/html") : null;
  const says = source ? source.body.textContent.trim() !== "" : false;
  // A picture on its own: the file is the picture, whatever its HTML names (a web address, a file on the computer).
  if (files.length > 0 && !says) {
    const linked = source?.body.querySelector("a[href] img") ? source.body.querySelector("a[href]")?.getAttribute("href") ?? "" : "";
    const as = source?.body.querySelector("img");
    const size = as ? shownAs(as) : { width: undefined, height: undefined, most: undefined };
    const pictures = files.map((f) => ({ key: newKey(), blob: f, name: /^image\.\w+$/i.test(f.name) ? "Picture" : f.name, ...size }));
    const safe = /^(?:https?:\/\/|mailto:)[^"<>\s]+$/i.test(linked) ? linked : "";
    return { html: pictures.map((p) => (safe ? `<a href="${safe}">${placeholder(p.key)}</a>` : placeholder(p.key))).join(" "), pictures, lost: 0 };
  }
  if (!source) return null;
  const unnamed = [...source.querySelectorAll("img")].filter((img) => bytesOf(img.getAttribute("src") ?? "") === null && !img.dataset.bannerId);
  const each = [unnamed, unnamed.filter((img) => !dot(img)), unnamed.filter((img) => !thin(img))];
  // Told apart by their order only when none is missing: never one picture in another's place. Outlook copies the dots along, too.
  const inOrder: Blob[] = unnamed.every(dot) ? [] : files.length > 0 && each.some((some) => some.length === files.length) ? files : rtfPictures(data.getData("text/rtf"));
  const named = each.find((some) => some.length === inOrder.length) ?? [];
  unnamed.forEach((img) => { img.setAttribute("data-nth", String(named.indexOf(img))); }); // pastedHtml reads the HTML anew
  const pictures: PastedPictures["pictures"] = [];
  let lost = 0;
  const look: Look = {
    picture: (img, doc) => {
      if (dot(img)) return null;
      const out = doc.createElement("img");
      const size = shownAs(img);
      if (/^ebn_\w{26}$/.test((img as HTMLElement).dataset.bannerId ?? "")) { // copied within HyPlug: the same picture
        out.setAttribute("data-banner-id", (img as HTMLElement).dataset.bannerId ?? "");
        if (size.width) out.setAttribute("width", String(size.width));
        return out;
      }
      const nth = img.getAttribute("data-nth");
      const blob = nth === null ? bytesOf(img.getAttribute("src") ?? "") : inOrder[Number(nth)] ?? null;
      if (!blob) { if (!thin(img)) lost += 1; return null; }
      const key = newKey();
      pictures.push({ key, blob, name: img.getAttribute("alt")?.trim().slice(0, 60) || "Picture", ...size });
      out.setAttribute("data-adding", key);
      out.setAttribute("alt", "");
      return out;
    },
  };
  const kept = pastedHtml(source.documentElement.outerHTML, look);
  return kept || lost > 0 ? { html: kept, pictures, lost } : null;
}
