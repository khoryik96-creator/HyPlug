// Two of a job ad's forms (1.307.0), each in the ad's own place: the blind
// ad's title and text, and having the AI write the blind ad again, CV Studio's
// way: the client's identity taken out, company size described broadly, the
// wording paraphrased, the tech stack and requirements kept.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { jobAdsKey } from "../../api/keys";
import { fieldErrors } from "../forms";
import { SaveError } from "../SaveError";
import { type Ad, blindRewritesKey } from "./adState";

type Tone = Schemas["BlindRewriteTone"];
type Strength = Schemas["BlindRewriteStrength"];
type Choice<T> = { value: T; label: string; note?: string };

/** One choice of a few, each a whole box to click. */
export function Choices<T extends string>({ legend, name, value, options, onPick }: {
  legend: ReactNode; name: string; value: T; options: Choice<T>[]; onPick: (value: T) => void;
}) {
  return (
    <fieldset className="posting-choices full">
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className={value === o.value ? "on" : undefined}>
          <input type="radio" name={name} checked={value === o.value} onChange={() => { onPick(o.value); }} />
          <span><strong>{o.label}</strong>{o.note && <small>{o.note}</small>}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** Whether a draft goes on the careers page by itself once the AI has written its blind version. */
export type WhenWritten = "publish" | "draft";
export const WhenWrittenChoice = ({ value, onPick }: { value: WhenWritten; onPick: (v: WhenWritten) => void }) => (
  <Choices legend="Once the AI has written the blind ad" name="whenWritten" value={value} onPick={onPick} options={[
    { value: "publish", label: "Put it on your careers page", note: "By itself, without the client's name" },
    { value: "draft", label: "Keep it as a draft", note: "Until you press Publish" },
  ]} />
);

export const Foot = ({ save, saving, onCancel }: { save: string; saving: boolean; onCancel: () => void }) => (
  <div className="row full">
    <button type="submit" disabled={saving}>{save}</button>
    <button type="button" className="link" onClick={onCancel}>Cancel</button>
  </div>
);

export function BlindAdForm({ ad, onDone }: { ad: Ad; onDone: (saved: boolean) => void }) {
  const client = useQueryClient();
  const [opened] = useState(ad); // saved with the version it was opened with
  const [form, setForm] = useState({ title: ad.blindTitle, text: ad.blindDescription ?? "" });
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PATCH("/v1/job-ads/{adId}", {
      params: { path: { adId: ad.id } },
      body: { version: opened.version, blindTitle: form.title, blindDescription: form.text.trim() ? form.text : null },
    })),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: jobAdsKey(ad.jobId) }); onDone(true); },
  });
  const errors = fieldErrors(save.error);
  return (
    <form className="posting-paper posting-form form-grid" aria-label="Edit blind ad" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h3 className="full">Edit the blind ad</h3>
      <label className="field full">Blind title<input required value={form.title} onChange={(e) => { setForm({ ...form, title: e.target.value }); }} />
        {errors.blindTitle && <small className="error">{errors.blindTitle}</small>}</label>
      <label className="field full">Blind text<textarea rows={18} value={form.text} onChange={(e) => { setForm({ ...form, text: e.target.value }); }} />
        {errors.blindDescription && <small className="error">{errors.blindDescription}</small>}</label>
      <Foot save="Save blind ad" saving={save.isPending} onCancel={() => { onDone(false); }} />
      <SaveError error={save.error} shown={["blindTitle", "blindDescription"]}
        onReload={() => { void client.invalidateQueries({ queryKey: jobAdsKey(ad.jobId) }); onDone(false); }} />
    </form>
  );
}

const TONES: Choice<Tone>[] = [
  { value: "professional", label: "Professional" }, { value: "conversational", label: "Conversational" }, { value: "concise", label: "Concise" },
];
const STRENGTHS: Choice<Strength>[] = [
  { value: "low", label: "Light", note: "Close to the original" }, { value: "medium", label: "Balanced", note: "The usual" }, { value: "high", label: "Strong", note: "In its own words" },
];

export function RewriteForm({ ad, onDone }: { ad: Ad; onDone: (sent: boolean) => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState({ tone: "professional" as Tone, strength: "medium" as Strength, removeAlso: "", whyJoinUs: "", whenWritten: "publish" as WhenWritten });
  const goesUp = ad.status === "draft" && ad.publishBlind; // the only ads the AI's blind version can put up
  const start = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/job-ads/{adId}/blind-rewrites", {
      params: { path: { adId: ad.id } },
      body: {
        tone: form.tone, strength: form.strength, removeAlso: form.removeAlso.trim() || null, whyJoinUs: form.whyJoinUs.trim() || null,
        // Always said: left out, it means yes, and an ad taken down while this was open would go up again unasked.
        publish: goesUp && form.whenWritten === "publish",
      },
    })),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: blindRewritesKey(ad.id) }); onDone(true); },
  });
  return (
    <form className="posting-paper posting-form form-grid" aria-label="Write the blind ad again" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
      <h3 className="full">Write the blind ad again with AI</h3>
      {ad.blindEdited && <p className="full muted">It takes the place of the blind ad you have now.</p>}
      <Choices legend="Tone" name="tone" value={form.tone} options={TONES} onPick={(tone) => { setForm({ ...form, tone }); }} />
      <Choices legend="Rewording" name="strength" value={form.strength} options={STRENGTHS} onPick={(strength) => { setForm({ ...form, strength }); }} />
      <label className="field full">Also take out (optional)
        <input value={form.removeAlso} maxLength={1000} placeholder="e.g. product or project names" onChange={(e) => { setForm({ ...form, removeAlso: e.target.value }); }} /></label>
      <label className="field full">Why join us (optional)
        <textarea rows={2} value={form.whyJoinUs} maxLength={2000} onChange={(e) => { setForm({ ...form, whyJoinUs: e.target.value }); }} /></label>
      {goesUp && <WhenWrittenChoice value={form.whenWritten} onPick={(whenWritten) => { setForm({ ...form, whenWritten }); }} />}
      <Foot save="Write it again" saving={start.isPending} onCancel={() => { onDone(false); }} />
      <SaveError error={start.error} shown={[]} onReload={() => { start.reset(); }} />
    </form>
  );
}
