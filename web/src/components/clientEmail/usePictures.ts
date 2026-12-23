// Pictures pasted, dropped or added to a message box that takes them (the
// email signature's): shown at once, uploaded behind, and saved by their id
// as a banner is. What was pasted without its picture is said, never left out
// silently.
import { type RefObject, useRef, useState } from "react";

import { insertHtml, plainToHtml } from "./richText";
import { pasteInto } from "./pasteHtml";
import { pastedPictures } from "./pastePictures";
import { isPicture, readyPicture } from "./pictures";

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
  settledChange: () => void;
};

export function usePictures(onPicture: OnPicture | undefined, { box, back, change, settledChange }: Editor) {
  const [problem, setProblem] = useState("");
  const done = useRef(new Map<string, { id: string; name: string } | null>()); // by placeholder; null: it could not be added
  const own = useRef(false); // something dragged from the message itself

  /** Every placeholder whose picture is uploaded becomes it, one that failed goes (in a step undone to, too). */
  const settle = () => {
    let any = false;
    box.current?.querySelectorAll<HTMLImageElement>("img[data-adding]").forEach((img) => {
      const now = done.current.get(img.dataset.adding ?? "");
      if (now === undefined) return;
      any = true;
      if (now === null) { img.remove(); return; }
      img.removeAttribute("data-adding");
      img.dataset.bannerId = now.id;
      img.alt = now.name;
    });
    return any;
  };

  const upload = (key: string, blob: Blob, name: string, width: number | undefined) => {
    const show = (set: (img: HTMLImageElement) => void) => { box.current?.querySelectorAll<HTMLImageElement>(`img[data-adding="${key}"]`).forEach(set); };
    const url = URL.createObjectURL(blob);
    show((img) => { img.src = url; img.style.maxWidth = "100%"; if (width) img.setAttribute("width", String(width)); });
    void (async () => {
      try {
        if (!onPicture) return;
        const ready = await readyPicture(blob, name, width);
        show((img) => { img.setAttribute("width", String(ready.width)); });
        done.current.set(key, { id: await onPicture(ready.file), name: ready.file.name.replace(/\.[^.]*$/, "") });
      } catch (err) {
        done.current.set(key, null);
        setProblem(`A picture was not added. ${err instanceof Error ? err.message : "Try again."}`);
      }
      if (settle()) settledChange();
    })();
  };

  /** Puts in what a paste or a drop holds. */
  const take = (data: DataTransfer) => {
    setProblem("");
    const got = pastedPictures(data);
    change(() => {
      const el = box.current;
      if (!el) return;
      if (!got) insertHtml(el, plainToHtml(data.getData("text/plain")));
      else if (got.html) pasteInto(el, got.html);
    });
    got?.pictures.forEach((p) => { upload(p.key, p.blob, p.name, p.width); });
    if (got && got.lost > 0) {
      setProblem(`${got.lost === 1 ? "A picture" : `${String(got.lost)} pictures`} could not be copied along with the text. `
        + "In Outlook or Word, right-click the picture, choose Copy and paste it here on its own, or save it and use Add a picture.");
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
