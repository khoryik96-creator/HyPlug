// The docked mail panel's folders as a narrow rail of icons (the owner's ask:
// "a very compact one with icons and tooltips"): Outlook's own folders by
// their icon, a folder of one's own by its first letters; each named in a
// tooltip, its unread count in a small badge; the one shown is marked.
import type { ReactNode } from "react";

import type { Schemas } from "../../api/client";
import { FolderIcon, folderIconKey } from "./folderIcons";
import { folderTree } from "./OutlookMessageList";

type Folder = Schemas["OutlookMailFolder"];

/** A folder of one's own, by its first letters ("Jobstreet" → "Jo", "Key Clients" → "KC"). */
export function folderInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length > 1) return words.slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("");
  const word = words[0] ?? "?";
  return word.charAt(0).toUpperCase() + word.slice(1, 2).toLowerCase();
}

const count = (n: number) => (n > 99 ? "99+" : String(n));

/** footer: the panel's own actions, under the folders (so no row above is needed). */
export function OutlookFolderRail({ folders, active, onChoose, footer }: {
  folders: Folder[]; active?: string; onChoose: (f: Folder) => void; footer?: ReactNode;
}) {
  return (
    <nav className="outlook-rail" aria-label="Outlook folders">
      {folderTree(folders).map(({ folder }) => {
        const own = folderIconKey(folder) === "folder";
        const label = folder.unread > 0 ? `${folder.name}, ${String(folder.unread)} unread` : folder.name;
        return (
          <button type="button" key={folder.id} className="outlook-rail-folder" aria-label={label} data-tip={folder.name}
            aria-current={active === folder.id ? "page" : undefined} onClick={() => { onChoose(folder); }}>
            {own ? <span className="outlook-rail-initials" aria-hidden="true">{folderInitials(folder.name)}</span> : <FolderIcon folder={folder} />}
            {folder.unread > 0 && <span className="outlook-rail-count" aria-hidden="true">{count(folder.unread)}</span>}
          </button>
        );
      })}
      {footer && <div className="outlook-rail-tools">{footer}</div>}
    </nav>
  );
}
