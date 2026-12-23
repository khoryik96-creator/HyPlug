// The message box with its toolbar: bold, italic, underline, strike, lists,
// indent, alignment, link, clear format, font, size, colour, insert a field
// ([Expected salary]) or a banner. CV Studio's email client, with indent.
// The email's own Attach file and Attach JD sit just left of Insert field.
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { Schemas } from "../../api/client";
import {
  AlignCenterIcon, AlignLeftIcon, AlignRightIcon, ClearFormatIcon, DeleteRowIcon, IndentIcon, LinkIcon, MoreIcon, NumberedListIcon, OutdentIcon, RowAboveIcon, RowBelowIcon, StepsIcon,
  StrikeIcon,
} from "../ActionIcons";
import { pastedHtml, pasteInto } from "./pasteHtml";
import { exec, fillTypedFields, insertHtml, insertValue, plainToHtml, restoreRange, saveRange, setFontSize, showBanners, spacedAt } from "./richText";
import { useEditorHistory } from "./editorHistory";
import { blockAt, ownPartEnd } from "./editorPlaces";
import { deletesPicture, PictureTools, takeOut } from "./PictureTools";
import { useTableResize } from "./tableResize";
import { updateCandidates } from "./candidateRows";
import { type OnPicture, usePictures } from "./usePictures";
import { addRow, caretInto, cellAt, deleteRow, nextCell, tableSpot } from "./tableRows";

const NONE: Record<string, string> = {};
const NO_FIELDS: Schemas["EmailField"][] = [];
const NO_TOKENS: readonly string[] = [];
const FONTS = ["Calibri", "Arial", "Georgia", "Times New Roman", "Verdana", "Tahoma"];
const SIZES = ["10", "11", "12", "14", "16", "18", "24"];

type Props = {
  compact?: boolean;
  iconTools?: boolean;
  invalid?: boolean;
  readOnly?: boolean;
  /** A paste keeps only tables and plain formatting (pasteHtml), else its words; nothing is dropped in (Outlook drafts). */
  cleanPaste?: boolean;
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

export function RichEditor({ compact = false, iconTools = false, invalid = false, readOnly = false, cleanPaste = false, focusAtStart = false, html, resetKey, onChange, fields: fieldOptions, banners, bannerUrls = NONE, onUploadBanner, onPicture, values, withheld = NO_TOKENS, inserting, insertElsewhere, onFocus, tools, toolsPanel, toolsEnd, corner, extraTools }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [picked, setPicked] = useState<HTMLImageElement | null>(null); // the picture clicked: its link and width show
  const [inTable, setInTable] = useState<"header" | "body" | null>(null); // where the caret is in a table: its row tools show
  const extras = !compact || expanded;
  const vals = values ?? NONE;
  const fields = fieldOptions ?? NO_FIELDS;
  const box = useRef<HTMLDivElement>(null);
  const reported = useRef("");
  const cursor = useRef<Range | null>(null); // where it was before a toolbar dropdown took the focus
  const resizing = useTableResize(box, () => { changed(); }, readOnly);
  const history = useEditorHistory(box, () => { pictures.settle(); setPicked(null); settled(); }); // a step undone or redone
  /** The pictures shown; one that comes later is not a change the person made. */
  const show = () => {
    showBanners(box.current, bannerUrls, () => { reported.current = box.current?.innerHTML ?? ""; history.amend(); });
  };

  /** The message with its pictures as they are now (an upload ended, a step came back): shown and reported, no step of its own. */
  const settled = () => {
    if (!box.current) return;
    show();
    reported.current = box.current.innerHTML;
    history.amend();
    onChange(reported.current);
  };

  useEffect(() => {
    if (!box.current) return;
    box.current.innerHTML = html;
    show();
    reported.current = box.current.innerHTML;
    history.replaced();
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
    const track = () => { if (box.current) { cursor.current = saveRange(box.current) ?? cursor.current; setInTable(tableSpot(box.current, cursor.current)); } };
    document.addEventListener("selectionchange", track);
    return () => { document.removeEventListener("selectionchange", track); };
  }, []);
  // A template's fields (and any typed before the values came) show their values.
  useEffect(() => {
    if (box.current && fillTypedFields(box.current, fields, vals)) {
      reported.current = box.current.innerHTML;
      history.amend();
      onChange(reported.current, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey, vals, fields]);

  const remember = () => { if (box.current) { cursor.current = saveRange(box.current) ?? cursor.current; setInTable(tableSpot(box.current, cursor.current)); } };
  const changed = (typing?: unknown) => {
    remember();
    if (!box.current) return;
    if (box.current.innerHTML !== reported.current) {
      reported.current = box.current.innerHTML;
      onChange(reported.current);
    }
    history.record(typing === true); // a step Ctrl+Z goes back from (reported early by an input event on the way, too)
  };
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
    history.hold(() => { exec(command, value); });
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
  // A row added below or above the caret's (or cell's), the caret in its first cell, or the caret's row taken out: one step to undo (1.246.0).
  const editRow = (change: "below" | "above" | "delete", at?: HTMLTableCellElement) => {
    if (!box.current) return;
    if (!at) back();
    const cell = at ?? cellAt(box.current, cursor.current);
    if (!cell) return;
    history.hold(() => {
      if (change === "delete") { deleteRow(cell); return; }
      const first = addRow(cell, change);
      if (first) caretInto(first);
    });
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
    if (!cell) { history.onKeyDown(e); return; }
    e.preventDefault();
    const to = nextCell(cell, e.shiftKey);
    if (to) { cursor.current = caretInto(to); setInTable(tableSpot(box.current, cursor.current)); }
    else if (!e.shiftKey) editRow("below", cell);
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
  // Toolbar buttons keep the cursor where it is in the message.
  const keep = (e: React.MouseEvent) => { e.preventDefault(); };
  const toolClass = iconTools ? "tool icon-action format-tool" : "tool";
  // A table's row tools are their icons whatever the toolbar, as Bullets and Link are.
  const rowTool = (label: string, change: "below" | "above" | "delete", icon: ReactNode) => (
    <button type="button" className={`${toolClass} format-tool icon-tool`} aria-label={label} data-tip={label}
      onMouseDown={keep} onClick={() => { editRow(change); }}>{icon}</button>
  );
  const button = (label: string, command: string, text: ReactNode = label) => (
    <button type="button" className={toolClass} aria-label={label} data-tip={iconTools ? label : undefined}
      onMouseDown={keep} onClick={() => { run(command); }}>{text}</button>
  );

  // Bullets and Link are their icons whatever the toolbar (1.133.0): the words took room.
  const iconButton = (label: string, command: string, icon: ReactNode) => (
    <button type="button" className={`${toolClass} format-tool icon-tool`} aria-label={label} data-tip={label}
      onMouseDown={keep} onClick={() => { run(command); }}>{icon}</button>
  );

  return (
    <div className="rich">
      <div className={compact ? "toolbar compact" : "toolbar"} role="toolbar" aria-label="Formatting">
        {button("Bold", "bold", iconTools ? <b>B</b> : "B")}
        {button("Italic", "italic", iconTools ? <i>I</i> : "I")}
        {button("Underline", "underline", iconTools ? <u>U</u> : "U")}
        <span className="extra-formatting" hidden={!extras}>{button("Strike", "strikeThrough", iconTools ? <StrikeIcon /> : "Strike")}
        </span>{iconButton("Bullets", "insertUnorderedList", <StepsIcon />)}
        <span className="extra-formatting" hidden={!extras}>
        {button("Numbered list", "insertOrderedList", iconTools ? <NumberedListIcon /> : "Numbered list")}
        {button("Indent", "indent", iconTools ? <IndentIcon /> : "Indent →")}
        {button("Outdent", "outdent", iconTools ? <OutdentIcon /> : "← Outdent")}
        {button("Left", "justifyLeft", iconTools ? <AlignLeftIcon /> : "Left")}
        {button("Center", "justifyCenter", iconTools ? <AlignCenterIcon /> : "Center")}
        {button("Right", "justifyRight", iconTools ? <AlignRightIcon /> : "Right")}
        </span><button type="button" className={`${toolClass} format-tool icon-tool`} aria-label="Link" data-tip="Link" onMouseDown={keep} onClick={() => {
          const url = window.prompt("Link to (https://…)");
          if (url && /^(https?:\/\/|mailto:)/i.test(url)) run("createLink", url);
        }}><LinkIcon /></button>
        <span className="extra-formatting" hidden={!extras}>{button("Clear format", "removeFormat", iconTools ? <ClearFormatIcon /> : "Clear format")}
        <select aria-label="Font" defaultValue="Calibri" onChange={(e) => { run("fontName", e.target.value); }}>
          {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <select aria-label="Size" defaultValue="12" onChange={(e) => { if (box.current) { back(); setFontSize(box.current, e.target.value); changed(); } }}>
          {SIZES.map((s) => <option key={s} value={s}>{s} pt</option>)}
        </select>
        <input type="color" aria-label="Text colour" defaultValue="#0b57a4" onChange={(e) => { run("foreColor", e.target.value); }} />
        </span>{onPicture && <label className="tool add-picture">Add a picture
          <input type="file" accept="image/*" multiple hidden onChange={(e) => { pictures.add([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </label>}{tools && <span className="toolbar-attach">{tools}</span>}{fieldOptions && <select aria-label="Insert field" value="" onChange={(e) => {
          const field = fields.find((f) => f.token === e.target.value);
          const value = field && vals[field.token];
          if (!field || !box.current) return;
          if (insertElsewhere?.(field, value || undefined)) return;
          if (!value) { insert(field.token); return; } // no value (or not asked for yet: filled when it comes); sending says so
          back();
          const el = box.current;
          history.hold(() => { insertValue(el, field.key, value); });
          changed();
        }}>
          <option value="">Insert field…</option>
          {fields.map((f) => <option key={f.key} value={f.token}>{f.label}{f.salary ? " (salary)" : ""}{values && !values[f.token] && !withheld.includes(f.token) ? " — no value" : ""}</option>)}
        </select>}
        {banners && <span className="extra-formatting" hidden={!extras}><select aria-label="Insert banner" value="" onChange={(e) => {
          if (e.target.value) insert(`<img data-banner-id="${e.target.value}" alt="banner"><br>`);
        }}>
          <option value="">Insert banner…</option>
          {banners.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        {onUploadBanner && (
          <label className="tool">
            Upload banner
            <input type="file" accept="image/png,image/jpeg,image/gif" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadBanner(f);
              e.target.value = "";
            }} />
          </label>
        )}
        </span>}{extraTools && <span className="extra-formatting" hidden={!extras}>{extraTools}</span>}{compact && <button type="button" className={toolClass} aria-expanded={expanded}
          aria-label={expanded ? "Less formatting" : "More formatting"} data-tip={iconTools ? (expanded ? "Less formatting" : "More formatting") : undefined}
          onMouseDown={keep} onClick={() => { setExpanded(!expanded); }}>
          {iconTools ? <MoreIcon /> : expanded ? "Less formatting" : "More formatting"}
        </button>}
        {toolsEnd}
        {/* Last, so the tools before them stay put as they come and go. No row above or taking out the headings. */}
        {inTable && !readOnly && <span className="table-tools" role="group" aria-label="Table rows">
          {inTable === "body" && rowTool("Row above", "above", <RowAboveIcon />)}
          {rowTool("Row below", "below", <RowBelowIcon />)}
          {inTable === "body" && rowTool("Delete row", "delete", <DeleteRowIcon />)}
        </span>}
      </div>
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
