// Several files dropped at once: each is tried, so one refused (too large, of a
// type not taken) does not keep the others out, and the message names those
// not added: only they are to be dropped again.
import { fieldErrors } from "./forms";
import { errorText } from "./refused";

const why = (error: unknown) => Object.values(fieldErrors(error))[0] ?? errorText(error);

export async function addEach(files: File[], add: (file: File) => Promise<void>): Promise<void> {
  const not: { name: string; error: unknown }[] = [];
  for (const f of files) {
    try { await add(f); } catch (error) { not.push({ name: f.name, error }); }
  }
  if (not.length === 0) return;
  if (files.length === 1) throw not[0]?.error; // as it is, with its reference
  throw new Error(`Not added: ${not.map((n) => `${n.name} (${why(n.error).replace(/\.$/, "")})`).join(", ")}.${not.length < files.length ? " The others were added." : ""}`);
}
