// CV and files: a profile keeps at most 8 files, CVs, formatted CVs and
// reference files together (the server's limit, 1.161.0). The count shown,
// and Upload greyed out with the reason once it is full.
import { IconButton, UploadIcon } from "./ActionIcons";

export const FILE_LIMIT = 8;

export function FileCount({ files }: { files: number }) {
  return <span className={`small docs-count${files >= FILE_LIMIT ? " full" : " muted"}`}
    title={`A profile keeps at most ${String(FILE_LIMIT)} files: CVs, formatted CVs and reference files together`}>{files} of {FILE_LIMIT} files</span>;
}

export function UploadButton({ files, onUpload }: { files: number; onUpload: () => void }) {
  return files >= FILE_LIMIT
    ? <IconButton label={`Upload: this profile has ${String(FILE_LIMIT)} files, the most it keeps. Delete one first.`} icon={<UploadIcon />} disabled onClick={onUpload} />
    : <IconButton label="Upload" icon={<UploadIcon />} className="icon-primary" onClick={onUpload} />;
}
