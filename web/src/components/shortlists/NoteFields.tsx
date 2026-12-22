// "Add a detail" beside each note on a client link: the candidate's expected
// salary, notice period, current title and the like, put in as "Notice
// period: 1 month", as the client email's fields are. Names are not offered
// (a hidden name stays hidden), nor the current employer when it is hidden,
// as with a blind CV (it would tell who they are), nor email or phone (a note
// never holds them). A salary is
// asked for only when chosen, so it is counted as shown, as in an email; the
// note then says it holds one (only those who may see salaries read it).
import { useMutation, useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { emailTemplatesKey } from "../../api/keys";

type Field = Schemas["EmailField"];

const NAMES = new Set(["candidate.firstName", "candidate.lastName", "candidate.fullName"]);
/** What a blind CV leaves out besides the name: who they work for. */
const NAMES_THEM = new Set(["candidate.currentCompany"]);

/** The fields a note to the client may hold: the candidate's, without their
 * name (nor, with a blind CV, their current employer). */
export function noteFields(fields: Field[], blind = false): Field[] {
  return fields.filter((f) => f.key.startsWith("candidate.") && !NAMES.has(f.key) && !(blind && NAMES_THEM.has(f.key)));
}

/** The note with "Label: value" added on its own line (or alone when the note is empty). */
export function withDetail(note: string, label: string, value: string): string {
  const line = `${label}: ${value.replace(/\s+/g, " ").trim()}`;
  return note.trim() ? `${note.trimEnd()}\n${line}` : line;
}

/** onChange gets the note and whether the detail added was a salary. */
export function NoteFields({ candidateId, applicationId, name, note, blind = false, onChange }: {
  candidateId: string; applicationId: string; name: string; note: string;
  /** The client sees a reference instead of their name. */
  blind?: boolean;
  onChange: (note: string, salary: boolean) => void;
}) {
  const templates = useQuery({ queryKey: emailTemplatesKey, queryFn: async () => unwrap(await api.GET("/v1/email-templates")) });
  const fields = noteFields(templates.data?.fields ?? [], blind);
  const fill = useMutation({
    mutationFn: async (f: Field) => {
      const out = unwrap(await api.POST("/v1/email-previews", { body: {
        subject: "", bodyHtml: "", candidateId, applicationId, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kuala_Lumpur",
        ...(f.salary && { includeSalary: true }),
      } }));
      return { f, value: out.fieldValues[f.token] ?? "" };
    },
    onSuccess: ({ f, value }) => { if (value.trim()) onChange(withDetail(note, f.label, value), f.salary); },
  });
  if (fields.length === 0) return null;
  const empty = fill.data && !fill.data.value.trim() ? fill.data.f.label : "";
  return (
    <span className="note-fields">
      <select aria-label={`Add a detail of ${name}`} value="" disabled={fill.isPending}
        onChange={(e) => { const f = fields.find((x) => x.token === e.target.value); if (f) fill.mutate(f); }}>
        <option value="">{fill.isPending ? "Adding…" : "+ Add a detail…"}</option>
        {fields.map((f) => <option key={f.token} value={f.token}>{f.label}</option>)}
      </select>
      {empty && <span className="muted small" role="status">{empty}: not filled in on their page.</span>}
      {fill.error && <span className="error small" role="alert">Could not add it. Try again.</span>}
    </span>
  );
}
