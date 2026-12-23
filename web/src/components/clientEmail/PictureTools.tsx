// What a picture clicked in the message can be given: a link it opens (a
// banner's web page, a LinkedIn icon's profile), how wide it is shown, and
// taking it out. Under the toolbar while a picture is chosen.
import { useState } from "react";

const WIDTHS = [100, 150, 200, 300, 400, 500, 600];

/** An address as someone types it, as a link; null when it is none ("northwind" alone). */
export function asLink(typed: string): string | null {
  const text = typed.trim();
  if (/^(?:https?:\/\/|mailto:)\S+$/i.test(text)) return text;
  if (/^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(text)) return `mailto:${text}`;
  return /^[\w-]+(?:\.[\w-]+)+(?:[/?#]\S*)?$/.test(text) ? `https://${text}` : null;
}

/** Gives the picture a link, or takes its link away (""). */
function setLink(img: HTMLImageElement, href: string) {
  const link = img.closest("a");
  if (!href) { link?.replaceWith(...link.childNodes); return; }
  if (link && link.querySelectorAll("img").length === 1 && link.textContent.trim() === "") { link.setAttribute("href", href); return; }
  const a = document.createElement("a");
  a.setAttribute("href", href);
  if (link) link.replaceWith(...link.childNodes); // shared with words or another picture: this one's is its own
  img.replaceWith(a);
  a.appendChild(img);
}

export function PictureTools({ img, change, onDone }: { img: HTMLImageElement; change: (make: () => void) => void; onDone: () => void }) {
  const [link, setLinkText] = useState(img.closest("a")?.getAttribute("href") ?? "");
  const [problem, setProblem] = useState(false);
  const [saved, setSaved] = useState(false);
  const [width, setWidth] = useState(Number(img.getAttribute("width")) || Math.round(img.getBoundingClientRect().width));
  const save = () => {
    const href = link.trim() === "" ? "" : asLink(link);
    setProblem(href === null);
    if (href === null) return;
    change(() => { setLink(img, href); });
    setLinkText(href);
    setSaved(true);
  };
  return (
    <div className="picture-tools" role="group" aria-label="Picture">
      <label className="inline">Link
        <input type="text" inputMode="url" value={link} placeholder="www.yourcompany.com" aria-invalid={problem || undefined}
          onChange={(e) => { setLinkText(e.target.value); setSaved(false); setProblem(false); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }} />
      </label>
      <button type="button" className="tool" onClick={save}>{link.trim() === "" && img.closest("a") ? "Remove link" : "Set link"}</button>
      <label className="inline">Width
        <select value={width} onChange={(e) => {
          const next = Number(e.target.value);
          setWidth(next);
          change(() => { img.setAttribute("width", String(next)); img.style.removeProperty("width"); img.style.removeProperty("height"); });
        }}>
          {[...new Set([...WIDTHS, width])].sort((a, b) => a - b).map((w) => <option key={w} value={w}>{w} px</option>)}
        </select>
      </label>
      <button type="button" className="tool" onClick={() => { change(() => { (img.closest("a")?.childNodes.length === 1 ? img.closest("a") : img)?.remove(); }); onDone(); }}>Remove picture</button>
      {saved && <span className="muted small" role="status">{link ? "The picture opens this link." : "No link."}</span>}
      {problem && <span className="small error" role="alert">Write a web address (www.yourcompany.com) or an email address.</span>}
    </div>
  );
}
