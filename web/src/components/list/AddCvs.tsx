// Files chosen by hand to add candidates from (CVs can also be dropped anywhere on the page).
import { useState } from "react";

import { UploadIcon } from "../ActionIcons";
import { CV_TYPES } from "../DropZone";

export function AddCvs({ onAdd, className, iconOnly = false }: { onAdd: (files: File[]) => void; className: string; iconOnly?: boolean }) {
  const [picker, setPicker] = useState(0); // a new input after each pick, so the same file can be picked again
  return (
    <label className={className} title="Add candidates from their CVs: press to choose the files, or drop them anywhere on this page">
      <UploadIcon /><span className={iconOnly ? "visually-hidden" : undefined}>Add CVs</span>
      <input key={picker} type="file" accept={CV_TYPES} multiple className="visually-hidden" onChange={(e) => { onAdd([...(e.target.files ?? [])]); setPicker((n) => n + 1); }} />
    </label>
  );
}
