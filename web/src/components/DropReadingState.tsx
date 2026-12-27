import { AiError, ended } from "./AiError";

/** What stands under a document dropped on a company while Bola reads it, or when it could not. */
export function DropReadingState({ read, what, fileName }: {
  read: { reading?: { error: string | null }; error: unknown; waiting: boolean; gaveUp: boolean }; what: "benefits" | "terms"; fileName: string;
}) {
  if (read.error) return <p className="warning">{read.error instanceof Error ? read.error.message : "Bola could not read this file."}</p>;
  if (read.gaveUp) return <p className="warning">Bola has been reading {fileName} for fifteen minutes and has not finished, so it has stopped waiting. The file is kept.</p>;
  if (read.waiting) return <p className="small muted" role="status">Bola is reading the {what} in {fileName}…</p>;
  return <p className="warning">Bola could not read the {what} in {fileName}: <AiError text={ended(read.reading?.error ?? "it did not say why")} /> The file is kept.</p>;
}
