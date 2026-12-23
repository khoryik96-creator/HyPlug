// Line spacing on the message's toolbar, as in Outlook (1.262.0): 1.0 to 3.0
// lines, the present one ticked, and the space before and after the paragraph
// the caret is in, or all those selected.
import { CheckIcon, LineSpacingIcon } from "../ActionIcons";
import type { EditMessage, LookAtMessage } from "./editorEdits";
import { hasSpace, lineSpacingAt, setLineSpacing, setSpace, SPACINGS, spacingName } from "./lineSpacing";
import { ToolPopover } from "./ToolPopover";

export function SpacingMenu({ className, disabled, look, edit }: { className: string; disabled: boolean; look: LookAtMessage; edit: EditMessage }) {
  return (
    <ToolPopover label="Line spacing" kind="menu" disabled={disabled} className={className} icon={<LineSpacingIcon />}>
      {(close) => <Choices look={look} edit={(change) => { close(); edit(change); }} />}
    </ToolPopover>
  );
}

function Choices({ look, edit }: { look: LookAtMessage; edit: EditMessage }) {
  const now = look(lineSpacingAt) ?? null;
  const other = now !== null && !SPACINGS.includes(now);
  return (
    <>
      {SPACINGS.map((lines) => (
        <button key={lines} type="button" role="menuitemradio" aria-checked={now === lines} onClick={() => { edit((box, at) => setLineSpacing(box, at, lines)); }}>
          <span className="tick">{now === lines && <CheckIcon />}</span>{spacingName(lines)}
        </button>
      ))}
      {other && <span className="muted small tool-panel-note">Now {spacingName(now)}</span>}
      <span className="tool-panel-line" role="separator" />
      {(["before", "after"] as const).map((side) => {
        const has = look((box, at) => hasSpace(box, at, side)) ?? false;
        return <button key={side} type="button" role="menuitem" onClick={() => { edit((box, at) => setSpace(box, at, side, !has)); }}>
          <span className="tick" />{has ? "Remove" : "Add"} space {side} paragraph
        </button>;
      })}
    </>
  );
}
