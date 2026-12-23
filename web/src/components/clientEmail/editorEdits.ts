// What the toolbar's menus ask of the message (RichEditor): to be looked at
// where the caret or selection is, and to be changed there in one step that
// Ctrl+Z goes back from. A change gives where the selection goes, if it moved.

export type LookAtMessage = <T>(at: (box: HTMLElement, selection: Range | null) => T) => T | undefined;
export type EditMessage = (change: (box: HTMLElement, selection: Range | null) => Range | null) => void;
