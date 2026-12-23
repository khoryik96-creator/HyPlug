// Pictures pasted, dropped or added to a message box that takes them (the
// email signature's): shown at once, uploaded behind, and saved by their id
// as a banner is. What was pasted without its picture is said, never left out
// silently.
import { type RefObject, useRef, useState } from "react";

import { insertHtml, plainToHtml } from "./richText";
import { pasteInto } from "./pasteHtml";
import { pastedPictures } from "./pastePictures";
import { type Fit, isPicture, readyPicture } from "./pictures";

/** Uploads a picture and gives its id back. */
export type OnPicture = (file: File) => Promise<string>;

/** Whether a message still has a picture on its way (not to be saved yet: it would be lost). */
export const addingPictures = (html: string) => html.includes("data-adding=");

type Editor = {
  box: RefObject<HTMLDivElement | null>;
  /** Puts the cursor back where it was in the message. */
  back: () => void;
  /** Runs a change as one step to undo, and reports it. */
  change: (make: () => void) => void;
  /** The message as it is now, reported without a step of its own (a picture's upload is done). */
  settled: () => void;
};

/** A picture put in: shown from `url`, saved by `id` once uploaded; `failed`: it could not be added. */
type Picture = { url: string; name: string; width: number | undefined; id?: string; failed?: boolean };

export function usePictures(onPicture: OnPicture | undefined, { box, back, change, settled }: Editor) {
  const [problem, setProblem] = useState("");
  const known = useRef(new Map<string, Picture>()); // by placeholder, kept: a step undone to holds the placeholder still
  const own = useRef(false); // something dragged from the message itself

  /**
   * Every placeholder in the message (in a step undone to, too) with all that
   * is known of its picture by now: shown, as wide as it is, and once it is
   * uploaded the picture itself; one that failed goes. Whether that changed any.
   */
  const settle = () => {
    let any = false;
    box.current?.querySelectorAll<HTMLImageElement>("img[data-adding]").forEach((img) => {
      const now = known.current.get(img.dataset.adding ?? "");
      if (!now) return;
      const before = img.outerHTML;
      if (now.failed) { img.remove(); any = true; return; }
      if (img.getAttribute("src") !== now.url) img.setAttribute("src", now.url);
      img.style.maxWidth = "100%";
      if (now.width) img.setAttribute("width", String(now.width));
      if (now.id) {
        img.removeAttribute("data-adding");
        img.dataset.bannerId = now.id;
        img.alt = now.name;
      }
      any ||= img.outerHTML !== before;
    });
    return any;
  };

  const upload = async (key: string, blob: Blob, fit: Fit) => {
    const picture = known.current.get(key);
    if (!onPicture || !picture) return;
    try {
      const ready = await readyPicture(blob, picture.name, picture.width, fit);
      picture.width = ready.width;
      if (settle()) settled();
      picture.id = await onPicture(ready.file);
      picture.name = ready.file.name.replace(/\.[^.]*$/, "");
    } catch (err) {
      picture.failed = true;
      setProblem(`A picture was not added. ${err instanceof Error ? err.message : "Try again."}`);
    }
    if (settle()) settled();
  };

  /** Puts in what a paste or a drop holds. */
  const take = (data: DataTransfer) => {
    setProblem("");
    const got = pastedPictures(data);
    got?.pictures.forEach((p) => { known.current.set(p.key, { url: URL.createObjectURL(p.blob), name: p.name, width: p.width }); });
    change(() => {
      const el = box.current;
      if (!el) return;
      if (!got) insertHtml(el, plainToHtml(data.getData("text/plain")));
      else if (got.html) pasteInto(el, got.html);
      settle(); // shown, and as wide as it is, in the step Undo comes back to
    });
    got?.pictures.forEach((p) => { void upload(p.key, p.blob, p); });
    if (got && got.lost > 0) {
      setProblem(got.lost === 1
        ? "A picture could not be copied along with the text. Where you copied it from, right-click the picture, choose Copy image (or Copy) and paste it here on its own, or use Add a picture."
        : `${String(got.lost)} pictures could not be copied along with the text. Where you copied them from, right-click each one, choose Copy image (or Copy) and paste it here on its own, or use Add a picture.`);
    }
  };

  const add = (files: Iterable<File>) => {
    const data = new DataTransfer();
    for (const f of files) data.items.add(f);
    back();
    if ([...data.files].some(isPicture)) take(data);
    else setProblem("This file is not a picture HyPlug can read. Save it as a PNG or JPG and try again.");
  };

  const handlers = onPicture ? {
    onPaste: (event: React.ClipboardEvent) => { event.preventDefault(); take(event.clipboardData); },
    onDragStart: () => { own.current = true; },
    onDragEnd: () => { own.current = false; },
    onDragOver: (event: React.DragEvent) => { if (!own.current) event.preventDefault(); },
    onDrop: (event: React.DragEvent) => {
      if (own.current) { own.current = false; return; } // moved within the message: the browser's own
      event.preventDefault();
      const doc: { caretRangeFromPoint?: (x: number, y: number) => Range | null } = document; // Firefox has it from 2024 only
      const at = doc.caretRangeFromPoint?.(event.clientX, event.clientY);
      if (at && box.current?.contains(at.startContainer)) {
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(at);
      }
      take(event.dataTransfer);
    },
  } : undefined;
  return { handlers, add, settle, problem };
}
