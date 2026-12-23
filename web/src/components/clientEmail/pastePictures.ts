// The pictures of a paste or a drop: files (a screenshot, a banner copied or
// dragged from a folder), pictures written into the HTML (data:), and those
// Outlook and Word copy along: their HTML only names a file on the person's
// computer, which no browser may open, and the picture itself is in the
// clipboard's RTF.
import { isPicture } from "./pictures";
import { type Look, pastedHtml } from "./pasteHtml";

/** The message's HTML with each picture as `<img data-adding="k">`, and picture k. */
export type PastedPictures = { html: string; pictures: { key: string; blob: Blob; name: string; width: number | undefined }[]; lost: number };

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
      else if (c === "}") depth -= 1;
      else if (depth === 0) {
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

const widthOf = (img: Element) => {
  const style = /(?:^|;)\s*width\s*:\s*([\d.]+)(px|pt)?\s*(?:;|$)/i.exec(img.getAttribute("style") ?? "");
  const attr = /^\s*([\d.]+)(?:px)?\s*$/.exec(img.getAttribute("width") ?? "")?.[1];
  const px = attr ? Number(attr) : style ? Number(style[1]) * (style[2] === "pt" ? 4 / 3 : 1) : 0;
  return px > 0 ? Math.round(px) : undefined;
};

/** A dot that only tells the sender the email was read, not a picture anyone sees. */
const dot = (img: Element) => [img.getAttribute("width"), img.getAttribute("height")].some((v) => v !== null && /^\s*[012]\s*(?:px)?\s*$/.test(v));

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
    const width = source?.body.querySelector("img") ? widthOf(source.body.querySelector("img") as Element) : undefined;
    const pictures = files.map((f) => ({ key: newKey(), blob: f, name: /^image\.\w+$/i.test(f.name) ? "Picture" : f.name, width }));
    const safe = /^(?:https?:\/\/|mailto:)[^"<>\s]+$/i.test(linked) ? linked : "";
    return { html: pictures.map((p) => (safe ? `<a href="${safe}">${placeholder(p.key)}</a>` : placeholder(p.key))).join(" "), pictures, lost: 0 };
  }
  if (!source) return null;
  const imgs = [...source.querySelectorAll("img")].filter((img) => !dot(img));
  const unnamed = imgs.filter((img) => bytesOf(img.getAttribute("src") ?? "") === null && !img.dataset.bannerId);
  unnamed.forEach((img, i) => { img.setAttribute("data-nth", String(i)); }); // pastedHtml reads the HTML anew
  // Told apart by their order only when none is missing: never one picture in another's place.
  const inOrder = unnamed.length === 0 ? [] : unnamed.length === files.length ? (files as Blob[]) : rtfPictures(data.getData("text/rtf"));
  const pictures: PastedPictures["pictures"] = [];
  let lost = 0;
  const look: Look = {
    picture: (img, doc) => {
      if (dot(img)) return null;
      const out = doc.createElement("img");
      const width = widthOf(img);
      if (/^ebn_\w{26}$/.test((img as HTMLElement).dataset.bannerId ?? "")) { // copied within HyPlug: the same picture
        out.setAttribute("data-banner-id", (img as HTMLElement).dataset.bannerId ?? "");
        if (width) out.setAttribute("width", String(width));
        return out;
      }
      const at = Number(img.getAttribute("data-nth") ?? -1);
      const blob = at < 0 ? bytesOf(img.getAttribute("src") ?? "") : inOrder.length === unnamed.length ? inOrder[at] ?? null : null;
      if (!blob) { lost += 1; return null; }
      const key = newKey();
      pictures.push({ key, blob, name: img.getAttribute("alt")?.trim().slice(0, 60) || "Picture", width });
      out.setAttribute("data-adding", key);
      out.setAttribute("alt", "");
      return out;
    },
  };
  const kept = pastedHtml(source.documentElement.outerHTML, look);
  return kept || lost > 0 ? { html: kept, pictures, lost } : null;
}
