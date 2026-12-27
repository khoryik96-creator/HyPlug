// "Save as a new template" under an email being written: its subject and
// message become a template of their own (1.269.0: only they see it; the
// company's are made in Settings), the candidate's details put back as
// fields, the sender's signature left out.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { api, unwrap } from "../../api/client";
import { emailTemplatesKey } from "../../api/keys";
import { filledIn } from "../../requiredFields";
import { IconButton, PlusIcon } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import { unsigned } from "./useStartSigned";
import { valuesToTokens, withoutCaretMarks } from "./richText";

export function SaveAsTemplate({ subject, html, values }: { subject: string; html: string; values: Record<string, string> | undefined }) {
  const queryClient = useQueryClient();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const nameField = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/email-templates", {
      // The message's filled-in values are turned back into fields by the server.
      body: { name: name.trim(), subject: valuesToTokens(subject, values ?? {}), bodyHtml: withoutCaretMarks(unsigned(html)) },
    })),
    onSuccess: async () => { setNaming(false); await queryClient.invalidateQueries({ queryKey: emailTemplatesKey }); },
  });
  if (!naming) {
    return (
      <span className="save-template">
        {save.isSuccess && <span className="muted small" role="status">Saved as &ldquo;{save.data.name}&rdquo;, for you only. </span>}
        <IconButton label="Save as template" icon={<PlusIcon />} className="icon-outline template-icon" onClick={() => { setName(""); save.reset(); setNaming(true); }} />
      </span>
    );
  }
  return (
    <span className="save-template row">
      <input ref={nameField} required aria-label="New template name" placeholder="Template name" value={name} autoFocus onChange={(e) => { setName(e.target.value); }} />
      <button type="button" disabled={save.isPending} onClick={() => { if (filledIn(nameField.current)) save.mutate(); }}>Save template</button>
      <button type="button" className="link" onClick={() => { setNaming(false); }}>Cancel</button>
      <ErrorMessage error={save.error} />
    </span>
  );
}
