import { CloseIcon, MoveFolderIcon } from "../../ActionIcons";

/** At most this many are emailed at a time. */
export const EMAIL_MAX = 50;

/** The folder buttons as the bar beside the list has them (FolderView's actions). */
export const FOLDER_LOOK = { className: "cvs-do", add: <><MoveFolderIcon />To a folder</>, take: <><CloseIcon />Out of it</> };
