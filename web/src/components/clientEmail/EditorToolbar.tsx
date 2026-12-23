// The message's toolbar (RichEditor): bold, italic, underline, strike, lists,
// indent, alignment, link, line spacing, insert table, clear format, font,
// size, colour, insert a field ([Expected salary]) or a banner. The email's own
// Attach file and Attach JD sit just left of Insert field, and the tools of the
// table the caret is in come last. A compact one keeps the rest behind More formatting.
import { type ReactNode, useState } from "react";

import type { Schemas } from "../../api/client";
import {
  AlignCenterIcon, AlignLeftIcon, AlignRightIcon, ClearFormatIcon, IndentIcon, LinkIcon, MoreIcon, NumberedListIcon, OutdentIcon, StepsIcon,
  StrikeIcon,
} from "../ActionIcons";
import type { EditMessage, LookAtMessage } from "./editorEdits";
import { InsertTable } from "./InsertTable";
import { SpacingMenu } from "./SpacingMenu";
import type { TableSpot } from "./tableRows";
import { TableTools } from "./TableTools";
import "./editor-tools.css";

const NONE: Record<string, string> = {};
const FONTS = ["Calibri", "Arial", "Georgia", "Times New Roman", "Verdana", "Tahoma"];
const SIZES = ["10", "11", "12", "14", "16", "18", "24"];

type Props = {
  compact: boolean;
  iconTools: boolean;
  /** Tables can be put in (not in an appointment's notes, which keep none). */
  tables: boolean;
  /** The message cannot be changed now: no table tools, no menus. */
  readOnly: boolean;
  /** Where the caret is among the message's tables: in one, its tools show. */
  spot: TableSpot;
  /** A browser's own command on the selection. */
  run: (command: string, value?: string) => void;
  look: LookAtMessage;
  edit: EditMessage;
  insert: (html: string) => void;
  onFontSize: (pt: string) => void;
  onAddPictures: ((files: File[]) => void) | undefined;
  fields: Schemas["EmailField"][] | undefined;
  values: Record<string, string> | undefined;
  withheld: readonly string[];
  onField: (token: string) => void;
  banners: Schemas["EmailBanner"][] | undefined;
  onUploadBanner: ((file: File) => void) | undefined;
  tools: ReactNode;
  toolsEnd: ReactNode;
  extraTools: ReactNode;
};

export function EditorToolbar({ compact, iconTools, tables, readOnly, spot, run, look, edit, insert, onFontSize, onAddPictures, fields, values, withheld, onField, banners, onUploadBanner, tools, toolsEnd, extraTools }: Props) {
  const [expanded, setExpanded] = useState(false);
  const extras = !compact || expanded;
  // Toolbar buttons keep the cursor where it is in the message.
  const keep = (e: React.MouseEvent) => { e.preventDefault(); };
  const toolClass = iconTools ? "tool icon-action format-tool" : "tool";
  const button = (label: string, command: string, text: ReactNode = label) => (
    <button type="button" className={toolClass} aria-label={label} data-tip={iconTools ? label : undefined}
      onMouseDown={keep} onClick={() => { run(command); }}>{text}</button>
  );
  // Bullets, Link, Line spacing and Insert table are their icons whatever the toolbar (1.133.0): the words took room.
  const iconClass = `${toolClass} format-tool icon-tool`;
  const vals = values ?? NONE;

  return (
    <div className={compact ? "toolbar compact" : "toolbar"} role="toolbar" aria-label="Formatting">
      {button("Bold", "bold", iconTools ? <b>B</b> : "B")}
      {button("Italic", "italic", iconTools ? <i>I</i> : "I")}
      {button("Underline", "underline", iconTools ? <u>U</u> : "U")}
      <span className="extra-formatting" hidden={!extras}>{button("Strike", "strikeThrough", iconTools ? <StrikeIcon /> : "Strike")}</span>
      <button type="button" className={iconClass} aria-label="Bullets" data-tip="Bullets" onMouseDown={keep} onClick={() => { run("insertUnorderedList"); }}><StepsIcon /></button>
      <span className="extra-formatting" hidden={!extras}>
        {button("Numbered list", "insertOrderedList", iconTools ? <NumberedListIcon /> : "Numbered list")}
        {button("Indent", "indent", iconTools ? <IndentIcon /> : "Indent →")}
        {button("Outdent", "outdent", iconTools ? <OutdentIcon /> : "← Outdent")}
        {button("Left", "justifyLeft", iconTools ? <AlignLeftIcon /> : "Left")}
        {button("Center", "justifyCenter", iconTools ? <AlignCenterIcon /> : "Center")}
        {button("Right", "justifyRight", iconTools ? <AlignRightIcon /> : "Right")}
      </span>
      <SpacingMenu disabled={readOnly} className={iconClass} look={look} edit={edit} />
      <button type="button" className={iconClass} aria-label="Link" data-tip="Link" onMouseDown={keep} onClick={() => {
        const url = window.prompt("Link to (https://…)");
        if (url && /^(https?:\/\/|mailto:)/i.test(url)) run("createLink", url);
      }}><LinkIcon /></button>
      {tables && <InsertTable disabled={readOnly} className={iconClass} edit={edit} />}
      <span className="extra-formatting" hidden={!extras}>{button("Clear format", "removeFormat", iconTools ? <ClearFormatIcon /> : "Clear format")}
        <select aria-label="Font" defaultValue="Calibri" onChange={(e) => { run("fontName", e.target.value); }}>
          {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <select aria-label="Size" defaultValue="12" onChange={(e) => { onFontSize(e.target.value); }}>
          {SIZES.map((s) => <option key={s} value={s}>{s} pt</option>)}
        </select>
        <input type="color" aria-label="Text colour" defaultValue="#0b57a4" onChange={(e) => { run("foreColor", e.target.value); }} />
      </span>
      {onAddPictures && <label className="tool add-picture">Add a picture
        <input type="file" accept="image/*" multiple hidden onChange={(e) => { onAddPictures([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </label>}
      {tools && <span className="toolbar-attach">{tools}</span>}
      {fields && <select aria-label="Insert field" value="" onChange={(e) => { onField(e.target.value); }}>
        <option value="">Insert field…</option>
        {fields.map((f) => <option key={f.key} value={f.token}>{f.label}{f.salary ? " (salary)" : ""}{values && !vals[f.token] && !withheld.includes(f.token) ? " — no value" : ""}</option>)}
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
      </span>}
      {extraTools && <span className="extra-formatting" hidden={!extras}>{extraTools}</span>}
      {compact && <button type="button" className={toolClass} aria-expanded={expanded}
        aria-label={expanded ? "Less formatting" : "More formatting"} data-tip={iconTools ? (expanded ? "Less formatting" : "More formatting") : undefined}
        onMouseDown={keep} onClick={() => { setExpanded(!expanded); }}>
        {iconTools ? <MoreIcon /> : expanded ? "Less formatting" : "More formatting"}
      </button>}
      {toolsEnd}
      {/* Last, so the tools before them stay put as they come and go. */}
      {spot && tables && !readOnly && <TableTools spot={spot} toolClass={toolClass} edit={edit} />}
    </div>
  );
}
