// The message box with its toolbar (EditorToolbar): what is typed, pasted or
// put in there, one step to undo each. CV Studio's email client, with indent.
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import type { Schemas } from "../../api/client";
import type { EditMessage, LookAtMessage } from "./editorEdits";
import { EditorToolbar } from "./EditorToolbar";
import { pastedHtml, pasteInto } from "./pasteHtml";
import { exec, fillTypedFields, insertHtml, insertValue, plainToHtml, restoreRange, saveRange, setFontSize, showBanners, spacedAt } from "./richText";
import { useEditorHistory } from "./editorHistory";
import { blockAt, ownPartEnd } from "./editorPlaces";
import { deletesPicture, PictureTools, takeOut } from "./PictureTools";
import { useTableResize } from "./tableResize";
import { standAsSet } from "./tableWidths";
import { updateCandidates } from "./candidateRows";
import { type OnPicture, usePictures } from "./usePictures";
import { addRow, caretInto, cellAt, nextCell, type TableSpot, tableSpot } from "./tableRows";
import { keepLook, leavesList, LIST_COMMANDS } from "./listLook";

const NONE: Record<string, string> = {};
const NO_FIELDS: Schemas["EmailField"][] = [];
const NO_TOKENS: readonly string[] = [];

type Props = {
  compact?: boolean;
  iconTools?: boolean;
  invalid?: boolean;
  readOnly?: boolean;
  /** A paste keeps only tables and plain formatting (pasteHtml), else its words; nothing is dropped in (Outlook drafts). */
  cleanPaste?: boolean;
  /** false: no tables can be put in (an appointment's notes keep none). */
  tables?: boolean;
  focusAtStart?: boolean;
  /** What the box starts with; changing `resetKey` puts it back in. */
  html: string;
  resetKey: number;
  /** The message changed; fieldsFilled: only by fields put in as their values (a template's, when the values came). */
  onChange: (html: string, fieldsFilled?: boolean) => void;
  fields?: Schemas["EmailField"][];
  banners?: Schemas["EmailBanner"][];
  bannerUrls?: Record<string, string>;
  onUploadBanner?: (file: File) => void;
  /** Takes pictures (the email signature's, 1.254.6): pasted, dropped in or added, each uploaded and shown by the id given back. */
  onPicture?: OnPicture | undefined;
  /**
   * The candidate's value for each field, by token. A field is put in as its
   * value (highlighted, editable; the candidate's record is not changed);
   * a field without one stays as [Field] and is reported when sending.
   */
  values?: Record<string, string>;
  /**
   * Fields that have a value not asked for yet (a salary's: asked for, and counted as shown, only once
   * put in). Put in as their token, they are filled when their value comes.
   */
  withheld?: readonly string[];
  /** Something to put in where the cursor was (a booking link); a new id puts it in. */
  inserting?: { id: number; html: string; managed?: boolean; removeIds?:string[];order?:string[]; spaced?: boolean } | undefined;
  /**
   * A field picked while the cursor was last outside the message (in the
   * subject): put it there and say true; false puts it in the message.
   */
  insertElsewhere?: (field: Schemas["EmailField"], value: string | undefined) => boolean;
  /** The message got the focus (so fields go in it again). */
  onFocus?: () => void;
  /** Buttons of the email around it (Attach file, Attach JD), just left of Insert field (1.111.1). */
  tools?: ReactNode;
  /** What those buttons open (the JD picker), under the toolbar. */
  toolsPanel?: ReactNode;
  /** Buttons at the toolbar's end, after More formatting (the email's ✦ AI, 1.133.0). */
  toolsEnd?: ReactNode;
  /** Inside the message box, in its corner (the mic, 1.133.0). */
  corner?: ReactNode;
  /** More tools shown with More formatting (Outlook's Insert signature, 1.133.0). */
  extraTools?: ReactNode;
};

export function RichEditor({ compact = false, iconTools = false, invalid = false, readOnly = false, cleanPaste = false, tables = true, focusAtStart = false, html, resetKey, onChange, fields: fieldOptions, banners, bannerUrls = NONE, onUploadBanner, onPicture, values, withheld = NO_TOKENS, inserting, insertElsewhere, onFocus, tools, toolsPanel, toolsEnd, corner, extraTools }: Props) {
  const [picked, setPicked] = useState<HTMLImageElement | null>(null); // the picture clicked: its link and width show
  const [spot, setSpot] = useState<TableSpot>(null); // where the caret is among the tables: in one, its tools show
  const vals = values ?? NONE;
  const fields = fieldOptions ?? NO_FIELDS;
  const box = useRef<HTMLDivElement>(null);
  const reported = useRef("");
  const cursor = useRef<Range | null>(null); // where it was before a toolbar dropdown took the focus
  const resizing = useTableResize(box, () => { changed(); }, readOnly);
  const history = useEditorHistory(box, () => { pictures.settle(); setPicked(null); settled(); }); // a step undone or redone
  const remember = useCallback(() => { if (box.current) { cursor.current = saveRange(box.current) ?? cursor.current; setSpot(tableSpot(box.current, cursor.current)); } }, []);
  /** The pictures shown; one that comes later is not a change the person made. */
  const show = () => {
    showBanners(box.current, bannerUrls, () => { reported.current = box.current?.innerHTML ?? ""; history.amend(); });
  };

  /** The message with its pictures as they are now (an upload ended, a step came back): shown and reported, no step of its own. */
  function settled() {
    if (!box.current) return;
    show();
    reported.current = box.current.innerHTML;
    history.amend();
    onChange(reported.current);
  }

  useEffect(() => {
    if (!box.current) return;
    box.current.innerHTML = html;
    standAsSet(box.current);
    show();
    reported.current = box.current.innerHTML;
    history.replaced();
    // The place remembered was in the message before; what the page has left of it, at the very start, is not one the person chose.
    if (document.activeElement !== box.current && saveRange(box.current)) window.getSelection()?.removeAllRanges();
    cursor.current = null;
    setSpot(tableSpot(box.current, null));
    // Only when the message is replaced (a template), not on every change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);
  useEffect(() => {
    if (!focusAtStart || !box.current) return;
    const range = document.createRange();
    range.selectNodeContents(box.current);
    range.collapse(true);
    restoreRange(box.current, range);
    cursor.current = range;
  }, [focusAtStart]);
  useEffect(() => {
    if (!box.current) return;
    show();
    reported.current = box.current.innerHTML;
    history.amend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bannerUrls]);
  // Wherever the cursor goes in the message (a click, the keyboard, a field
  // just put in), it is remembered, so the next field goes exactly there.
  useEffect(() => {
    document.addEventListener("selectionchange", remember);
    return () => { document.removeEventListener("selectionchange", remember); };
  }, [remember]);
  // A template's fields (and any typed before the values came) show their values.
  useEffect(() => {
    if (box.current && fillTypedFields(box.current, fields, vals)) {
      reported.current = box.current.innerHTML;
      history.amend();
      onChange(reported.current, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey, vals, fields]);

  function changed(typing?: unknown) {
    remember();
    if (!box.current) return;
    if (box.current.innerHTML !== reported.current) {
      reported.current = box.current.innerHTML;
      onChange(reported.current);
    }
    history.record(typing === true); // a step Ctrl+Z goes back from (reported early by an input event on the way, too)
  }
  const typed = () => {
    box.current?.querySelectorAll<HTMLElement>("[data-missing-detail]").forEach((node)=>{
      const text=node.textContent.trim();
      if(text && text!=="—" && !/\((?:unit not specified|component needs review|amount needs review)\)/.test(text)){delete node.dataset.missingDetail;node.removeAttribute("title");}
    });
    if (box.current) fillTypedFields(box.current, fields, vals); // "[Expected salary]" typed in full becomes its value
    changed(true);
  };
  const back = () => { if (box.current) restoreRange(box.current, cursor.current); };
  const run = (command: string, value?: string) => {
    back();
    const el = box.current;
    history.hold(() => { if (el && LIST_COMMANDS.has(command)) keepLook(el, () => { exec(command); }); else exec(command, value); });
    changed();
  };
  const insert = (fragment: string, spaced = false) => {
    if (!box.current) return;
    // No cursor yet: above the signature and the email quoted below it (a reply's), else where the cursor was (or at the end).
    const below = cursor.current ? null : ownPartEnd(box.current);
    if (below) below.insertAdjacentHTML("beforebegin", /^\s*<(?:p|div|ul|ol|table|h\d|blockquote)\b/i.test(fragment) ? fragment : `<p>${fragment}</p>`);
    else {
      back();
      const el = box.current;
      history.hold(() => { insertHtml(el, spaced ? spacedAt(el, fragment) : fragment); });
    }
    show();
    changed();
  };
  const step = (make: () => void) => { history.hold(make); show(); changed(); };
  const pictures = usePictures(onPicture, { box, back, change: step, settled });
  /** What a toolbar's menu asks of the message, where the caret or selection is or was. */
  const look: LookAtMessage = (at) => (box.current ? at(box.current, cursor.current) : undefined);
  /** A change it makes there: one step to undo. With no caret in the message yet none is put there, so the next choice is for all of it too. */
  const edit: EditMessage = (change) => {
    const el = box.current;
    if (!el || readOnly) return;
    const at = cursor.current;
    if (at) restoreRange(el, at);
    history.hold(() => {
      const to = change(el, at);
      if (to) { restoreRange(el, to); cursor.current = to; }
    });
    changed();
  };
  const insertField = (token: string) => {
    const field = fields.find((f) => f.token === token);
    const value = field && vals[field.token];
    if (!field || !box.current) return;
    if (insertElsewhere?.(field, value || undefined)) return;
    if (!value) { insert(field.token); return; } // no value (or not asked for yet: filled when it comes); sending says so
    back();
    const el = box.current;
    history.hold(() => { insertValue(el, field.key, value); });
    changed();
  };
  // Tab in a table goes to the next cell (Shift+Tab the one before), and adds a row after the last, as in Word and Outlook.
  const keyDown = (e: React.KeyboardEvent) => {
    if (picked?.isConnected && deletesPicture(e, picked)) {
      e.preventDefault();
      step(() => { takeOut(picked); });
      setPicked(null);
      return;
    }
    const sel = window.getSelection();
    const cell = e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey && sel && sel.rangeCount > 0 ? cellAt(box.current, sel.getRangeAt(0)) : null;
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && box.current && leavesList(box.current)) {
      e.preventDefault();
      remember();
      run("insertParagraph"); // the line after a list is spaced as its items are
      return;
    }
    if (!cell) { history.onKeyDown(e); return; }
    e.preventDefault();
    const to = nextCell(cell, e.shiftKey);
    if (to) { cursor.current = caretInto(to); setSpot(tableSpot(box.current, cursor.current)); }
    else if (!e.shiftKey) edit(() => { const first = addRow(cell); return first && caretInto(first); });
  };
  useEffect(() => {
    if (!inserting || !box.current) return;
    if (inserting.removeIds || inserting.order) {
      updateCandidates(box.current, inserting.removeIds, inserting.order);
      cursor.current=null;changed();return;
    }
    if (inserting.managed) {
      if (!inserting.html) return;
      // Candidates put in again: a new table below the last one (1.228.1), never in its place.
      const last=[...box.current.querySelectorAll('[data-candidate-summary="true"]')].at(-1);
      if (last) { last.insertAdjacentHTML("afterend",inserting.html);cursor.current=null;changed();return; }
      // A standalone block below the paragraph the cursor is in (else at the
      // end). Browser insertHTML can merge its first row into the
      // introduction, which would delete that writing with the candidate.
      const paragraph = blockAt(box.current, cursor.current);
      // No cursor yet: above the signature and the quoted message (a reply's), else at the end.
      const below = paragraph ? null : ownPartEnd(box.current);
      if (paragraph) paragraph.insertAdjacentHTML("afterend", inserting.html);
      else if (below) below.insertAdjacentHTML("beforebegin", inserting.html);
      else box.current.insertAdjacentHTML("beforeend", inserting.html);
      cursor.current=null;changed();return;
    }
    insert(inserting.html, inserting.spaced);
    // Once per request, not when insert is made again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inserting?.id]);
  return (
    <div className="rich">
      <EditorToolbar compact={compact} iconTools={iconTools} tables={tables} readOnly={readOnly} spot={spot} run={run} look={look} edit={edit} insert={insert}
        onFontSize={(pt) => { if (box.current) { back(); setFontSize(box.current, pt); changed(); } }} onAddPictures={onPicture ? pictures.add : undefined}
        fields={fieldOptions} values={values} withheld={withheld} onField={insertField} banners={banners} onUploadBanner={onUploadBanner}
        tools={tools} toolsEnd={toolsEnd} extraTools={extraTools} />
      {toolsPanel}
      {onPicture && picked?.isConnected && <PictureTools key={picked.dataset.bannerId ?? picked.src} img={picked} change={step} onDone={() => { setPicked(null); }} />}
      <div className={corner ? "rich-box-wrap with-corner" : "rich-box-wrap"}>
      <div ref={box} className="rich-box" contentEditable={!readOnly} suppressContentEditableWarning role="textbox" aria-multiline="true"
        aria-label="Message" aria-invalid={invalid || undefined} aria-readonly={readOnly || undefined} tabIndex={0}
        onInput={typed} onBlur={changed} onKeyUp={remember} onKeyDown={readOnly ? undefined : keyDown} onMouseUp={remember} onFocus={onFocus} {...resizing} {...pictures.handlers}
        onClick={onPicture ? (e) => {
          const img = e.target instanceof HTMLImageElement && !e.target.dataset.adding ? e.target : null;
          setPicked(img);
          if (img) window.getSelection()?.selectAllChildren(img.closest("a") ?? img);
        } : undefined}
        onDrop={cleanPaste ? (event) => { event.preventDefault(); } : pictures.handlers?.onDrop}
        onPaste={cleanPaste ? (event) => {
          event.preventDefault();
          const pasted = event.clipboardData, kept = pastedHtml(pasted.getData("text/html"));
          if (readOnly || !box.current) return;
          const el = box.current;
          history.hold(() => { if (kept) pasteInto(el, kept); else insertHtml(el, plainToHtml(pasted.getData("text/plain"))); });
          changed();
        } : pictures.handlers?.onPaste} />
      {corner && <span className="rich-corner">{corner}</span>}
      </div>
      {pictures.problem && <p className="error small" role="alert">{pictures.problem}</p>}
    </div>
  );
}
