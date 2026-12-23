// Settings > Your account: the person's email signature, pasted from Outlook
// or Word as it looks there or written here, with its pictures and their links
// (1.254.6), added to the emails they write in Outlook Mail.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, throwFor, unwrap } from "../api/client";
import { getToken } from "../auth";
import { RichEditor } from "./clientEmail/RichEditor";
import { useBanners } from "./clientEmail/useBanners";
import { addingPictures } from "./clientEmail/usePictures";
import { ErrorMessage } from "./ErrorMessage";
import { emailSignatureKey } from "./outlook/OutlookComposeTools";

/** A picture of the person's own: kept for their signature, not listed with the company's banners. */
async function addPicture(file: File): Promise<string> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch("/v1/email-signature/pictures", { method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
  if (!res.ok) await throwFor(res);
  return ((await res.json()) as { id: string }).id;
}

export function EmailSignature() {
  const client = useQueryClient();
  const [done, setDone] = useState(0); // the version just saved here: the form says so
  const saved = useQuery({ queryKey: emailSignatureKey, queryFn: async () => unwrap(await api.GET("/v1/email-signature")) });
  return (
    <section className="panel email-signature" aria-label="Email signature">
      <h3>Email signature</h3>
      <p className="muted small">Added to the emails you write in Outlook Mail: new messages, replies and forwards, above the quoted message. Delete it from any one email as you write it.</p>
      <p className="muted small">Paste it from Outlook or Word, with its pictures and links, or write it here. Click a picture to give it a link or change its size.</p>
      <ErrorMessage error={saved.error} />
      {saved.data && <SignatureForm key={saved.data.version} saved={saved.data} justSaved={done > 0 && done === saved.data.version}
        onSaved={(s) => { client.setQueryData(emailSignatureKey, s); setDone(s.version); }} />}
    </section>
  );
}

function SignatureForm({ saved, justSaved, onSaved }: { saved: Schemas["EmailSignature"]; justSaved: boolean; onSaved: (s: Schemas["EmailSignature"]) => void }) {
  const { banners, urls } = useBanners();
  const [html, setHtml] = useState(saved.bodyHtml);
  const adding = addingPictures(html);
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PUT("/v1/email-signature", { body: { bodyHtml: html, version: saved.version } })),
    onSuccess: onSaved,
  });
  return (
    <>
      <RichEditor compact html={saved.bodyHtml} resetKey={saved.version} onChange={setHtml} banners={banners.length > 0 ? banners : undefined} bannerUrls={urls}
        onPicture={addPicture} />
      <div className="row">
        <button type="button" className="primary" disabled={save.isPending || adding || html === saved.bodyHtml} onClick={() => { save.mutate(); }}>Save signature</button>
        {adding && <span className="muted small" role="status">Adding the picture…</span>}
        {justSaved && html === saved.bodyHtml && <span className="muted small" role="status">Saved. It is in the next email you write in Outlook Mail.</span>}
      </div>
      <ErrorMessage error={save.error} />
    </>
  );
}
