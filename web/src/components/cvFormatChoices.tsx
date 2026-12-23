// How a CV made CV Studio's way has its paragraphs aligned and its About Him /
// Her summary written, for one candidate's CV and for several. Asked the first
// time; from then on kept in the person's own settings (any computer) and said
// in one line, with Change. The direction and tone is about one candidate, so
// it is asked each time and never kept.
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { preferencesKey } from "./candidateColumns";

type Choices = Schemas["CvFormatChoices"];
type Preferences = Schemas["Preferences"];

const DEFAULTS: Choices = { alignment: "left", summary: true, summaryLength: "normal", summaryFocus: "general" };
const LENGTHS: [Choices["summaryLength"], string][] = [["short", "Short (4-5)"], ["normal", "Normal (6-7)"], ["detailed", "Detailed (8-10)"]];
const FOCUSES: [Choices["summaryFocus"], string][] = [["general", "General focus"], ["technology", "Technology"], ["leadership", "Leadership"], ["commercial", "Commercial"]];

/** Where the summary's choices were remembered before they were kept for the person: the start for someone with none kept yet. */
const BROWSER_KEY = "hiringplug.studio.summary";

function startHere(): Choices {
  try {
    const saved = JSON.parse(localStorage.getItem(BROWSER_KEY) ?? "{}") as { write?: unknown; length?: unknown; focus?: unknown };
    return {
      ...DEFAULTS,
      summary: typeof saved.write === "boolean" ? saved.write : DEFAULTS.summary,
      summaryLength: LENGTHS.find(([key]) => key === saved.length)?.[0] ?? DEFAULTS.summaryLength,
      summaryFocus: FOCUSES.find(([key]) => key === saved.focus)?.[0] ?? DEFAULTS.summaryFocus,
    };
  } catch { return DEFAULTS; }
}

function forgetHere() {
  try { localStorage.removeItem(BROWSER_KEY); } catch { /* private window: nothing was remembered */ }
}

/** The choices in words, as in "As last time: justified paragraphs, detailed summary, technology focus." */
export function choicesInWords(c: Choices): string {
  const paragraphs = c.alignment === "justify" ? "justified paragraphs" : "paragraphs aligned left";
  return c.summary ? `${paragraphs}, ${c.summaryLength} summary, ${c.summaryFocus} focus` : `${paragraphs}, no AI summary`;
}

/** How long the person's own settings are waited for; then those read before are used, or with none the boxes are shown. */
export const SETTINGS_WAIT_MS = 1000;

/**
 * Whether what a CV is formatted with is kept for the next one:
 * - "chosen": it was chosen in this form, so yes;
 * - "first": the boxes stood as they came, so only while the person has none kept;
 * - "same": it is last time's as this form read it, so no: another tab or computer may have kept others since.
 */
type Keep = "chosen" | "first" | "same";

type Shown = {
  choices: Choices;
  /** The boxes (nothing kept, not known, or Change pressed), or one line. */
  boxes: boolean;
  /** Change was pressed: the first box takes the place of the button just used. */
  changed: boolean;
  keep: Keep;
  /** What was kept, as far as this form knew when it opened (undefined: none, or not known). */
  over?: Choices | undefined;
};

/** What a CV is formatted with, exactly as the screen says when the button is pressed. */
export type SentFormat = Pick<Shown, "choices" | "keep" | "over"> & { direction: string };

/** The summary and alignment of a format request. */
export function formatFields({ choices, direction }: SentFormat) {
  if (!choices.summary) return { alignment: choices.alignment, summary: "none" as const };
  const said = direction.trim();
  return { alignment: choices.alignment, summary: choices.summaryLength, summaryFocus: choices.summaryFocus, ...(said ? { summaryDirection: said } : {}) };
}

const readSettings = async () => unwrap(await api.GET("/v1/me/preferences"));
const saveKey = ["save-cv-format"] as const;
type Save = Pick<Shown, "choices" | "keep" | "over">;

const same = (a?: Choices, b?: Choices) => a?.alignment === b?.alignment && a?.summary === b?.summary
  && a?.summaryLength === b?.summaryLength && a?.summaryFocus === b?.summaryFocus;

/** What was last chosen in this tab, when the server may not have it: it is being saved, or that failed (known for 5 minutes, as any save is). */
function lastChosenHere(client: QueryClient) {
  const last = client.getMutationCache().findAll({ mutationKey: saveKey }).findLast((m) => (m.state.variables as Save | undefined)?.keep === "chosen");
  if (!last || last.state.status === "success") return undefined;
  return { ...(last.state.variables as Save), saving: last.state.status === "pending" };
}

export function useCvFormat() {
  const queryClient = useQueryClient();
  // Read again each time a form opens, however lately it was read: another tab or computer may have kept others since.
  const prefs = useQuery({ queryKey: preferencesKey, queryFn: readSettings, staleTime: 60_000, refetchOnMount: "always" });
  const [late, setLate] = useState(false);
  const [direction, setDirection] = useState("");
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => { setLate(true); }, SETTINGS_WAIT_MS);
    return () => { clearTimeout(timer); };
  }, []);
  // Settled once: settings that come later never move the boxes, or change what they say, under someone's hand.
  if (shown === null) {
    const read = prefs.isFetchedAfterMount && !prefs.isFetching;
    const here = lastChosenHere(queryClient);
    if (here?.saving || late || read) {
      const kept = here?.saving ? here.choices : prefs.data?.cvFormat; // being saved: newer than anything read meanwhile
      const unsaved = here && !here.saving && same(here.over, kept) ? here.choices : undefined; // could not be: still their last, unless others were kept since
      const choices = unsaved ?? kept;
      const again = unsaved && read && !prefs.isError; // saved with the next CV, then
      setShown({ choices: choices ?? startHere(), boxes: !choices, changed: false, keep: again ? "chosen" : choices ? "same" : "first", over: kept });
    }
  }
  const save = useMutation({
    mutationKey: saveKey,
    scope: { id: "cv-format" }, // one after another: the last one chosen is the one kept
    mutationFn: async ({ choices, keep }: Save) => {
      if (keep === "first") {
        const now = await readSettings(); // not what the form read: another tab may have kept some while it was open
        if (now.cvFormat) return now;
        // Signed out while that was read (the session's saves are cleared): the next person's settings are not touched.
        if (queryClient.isMutating({ mutationKey: saveKey }) === 0) throw new Error("signed out");
      }
      return unwrap(await api.PUT("/v1/me/preferences", { body: { cvFormat: choices } }));
    },
    onSuccess: async (saved) => {
      await queryClient.cancelQueries({ queryKey: preferencesKey }); // a read begun before the save does not know of it
      queryClient.setQueryData(preferencesKey, (old: Preferences | undefined) => ({ ...(old ?? saved), cvFormat: saved.cvFormat }));
      forgetHere();
      void queryClient.invalidateQueries({ queryKey: preferencesKey }); // not waited for: the next save goes at once
    },
    // One that fails is not said: the CV is being made, and the next one formatted here keeps them again (lastChosenHere).
  });
  return {
    shown, direction, setDirection,
    choose: (choices: Partial<Choices>) => { setShown((s) => s && { ...s, choices: { ...s.choices, ...choices }, keep: "chosen" }); },
    change: () => { setShown((s) => s && { ...s, boxes: true, changed: true }); },
    /** What to format with; null for the moment it takes to know. */
    sent: shown && { choices: shown.choices, direction, keep: shown.keep, over: shown.over } satisfies SentFormat,
    /** Kept for the next one, once a CV is formatted with it: what was chosen here, never what nobody touched over what is kept. */
    keep: ({ choices, keep, over }: SentFormat) => { if (keep !== "same") save.mutate({ choices, keep, over }); },
  };
}

/** The line, or the boxes: whether the AI writes a summary, its length and focus (CV Studio's), your direction and tone, and the paragraphs. */
export function CvFormatOptions({ format, error }: { format: ReturnType<typeof useCvFormat>; error?: string }) {
  const { shown, direction, setDirection, choose, change } = format;
  if (!shown) return <p className="muted small full" role="status">Getting your choices…</p>;
  const { choices } = shown;
  const tone = choices.summary && (
    <input className="summary-direction" aria-label="Direction and tone" maxLength={500} value={direction}
      placeholder="Direction & tone (optional)" title="e.g. Confident, concise; lead with team leadership"
      onChange={(e) => { setDirection(e.target.value); }} />
  );
  if (!shown.boxes) {
    return (
      <div className="full summary-options">
        <p className="as-last-time">As last time: {choicesInWords(choices)}.{" "}
          <button type="button" className="link" onClick={change}>Change</button></p>
        {tone}
        {error && <small className="error">{error}</small>}
      </div>
    );
  }
  return (
    <>
      <div className="full summary-options">
        <label className="row">
          <input type="checkbox" autoFocus={shown.changed} checked={choices.summary} onChange={(e) => { choose({ summary: e.target.checked }); }} /> AI summary
        </label>
        {choices.summary && (
          <>
            <select aria-label="Summary length" value={choices.summaryLength} onChange={(e) => { choose({ summaryLength: e.target.value as Choices["summaryLength"] }); }}>
              {LENGTHS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select aria-label="Summary focus" value={choices.summaryFocus} onChange={(e) => { choose({ summaryFocus: e.target.value as Choices["summaryFocus"] }); }}>
              {FOCUSES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </>
        )}
        {tone}
        {error && <small className="error">{error}</small>}
      </div>
      <label className="field">Paragraphs
        <select value={choices.alignment} onChange={(e) => { choose({ alignment: e.target.value === "justify" ? "justify" : "left" }); }}>
          <option value="left">Aligned left</option>
          <option value="justify">Justified</option>
        </select>
      </label>
    </>
  );
}
