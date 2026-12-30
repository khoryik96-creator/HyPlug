// The short badge shown for a file's type (PDF, DOCX, IMG…), from its content type.
const KIND: Record<string, string> = {
  "application/pdf": "PDF", "application/msword": "DOC", "application/rtf": "RTF", "text/plain": "TXT",
  "application/vnd.oasis.opendocument.text": "ODT",
};

export const fileKind = (contentType: string) => KIND[contentType] ?? (contentType.startsWith("image/") ? "IMG" : "DOCX");

/** The badge of a file that may be of a type HyPlug does not read (a spreadsheet an import brought): by its name's ending then. */
export const fileBadge = (f: { contentType: string; fileName: string }) =>
  (f.contentType === "application/octet-stream" ? /\.([a-z0-9]{1,4})$/i.exec(f.fileName)?.[1]?.toUpperCase() ?? "FILE" : fileKind(f.contentType));

/** A file's size for people: "84 KB", "1.2 MB". */
export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${String(Math.max(1, Math.round(bytes / 1024)))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
