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

/** Splits a link the picture shares with words or other pictures: what stands before and after it keeps its own. */
function splitLink(img: HTMLImageElement, link: HTMLAnchorElement) {
  const before = document.createRange();
  before.setStartBefore(link);
  before.setEndBefore(img);
  const after = document.createRange();
  after.setStartAfter(img);
  after.setEndAfter(link);
  for (const [side, range] of [["before", before], ["after", after]] as const) {
    const part = range.extractContents().querySelector("a");
    if (!part) continue;
    if (part.textContent.trim() !== "" || part.querySelector("img")) link[side](part);
    else if (part.textContent !== "" || part.querySelector("br")) link[side](...part.childNodes); // a space or a line: no link of its own
  }
}

/** Gives the picture a link, or takes its link away (""); only the picture's own. */
function setLink(img: HTMLImageElement, href: string) {
  const link = img.closest("a");
  if (link) splitLink(img, link);
  if (link && href) link.setAttribute("href", href);
  else if (link) link.replaceWith(...link.childNodes);
  else if (href) {
    const a = document.createElement("a");
    a.setAttribute("href", href);
    img.replaceWith(a);
    a.appendChild(img);
  }
}

/** Takes the picture out, and its link when that held nothing else. Alone on its line, the line stays: what is typed or pasted next goes there. */
export function takeOut(img: HTMLImageElement) {
  const link = img.closest("a");
  const alone = link && link.textContent.trim() === "" && link.querySelectorAll("img").length === 1;
  const gone = alone ? link : img;
  const line = gone.parentElement;
  gone.remove();
  if (line && !line.hasChildNodes()) line.append(document.createElement("br"));
}

/** Backspace or Delete while a clicked picture is all that is selected: the picture goes, not the letter before it or the words beside it. */
export function deletesPicture(e: React.KeyboardEvent, img: HTMLImageElement): boolean {
  if (e.key !== "Backspace" && e.key !== "Delete") return false;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return false;
  const at = selection.getRangeAt(0), clicked = document.createRange();
  clicked.selectNodeContents(img.closest("a") ?? img); // as the click selects it
  return at.compareBoundaryPoints(Range.START_TO_START, clicked) === 0 && at.compareBoundaryPoints(Range.END_TO_END, clicked) === 0;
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
      <button type="button" className="tool" onClick={() => { change(() => { takeOut(img); }); onDone(); }}>Remove picture</button>
      {saved && <span className="muted small" role="status">{link ? "The picture opens this link." : "No link."}</span>}
      {problem && <span className="small error" role="alert">Write a web address (www.yourcompany.com) or an email address.</span>}
    </div>
  );
}
