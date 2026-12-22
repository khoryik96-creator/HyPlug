// Why the AI could not do something, as the AI worker said it, shown where
// the AI was used (Bola, the assistant, benefits reading, CV formatting, fit
// scores, AI search, lead titles, interview prep, AI emails, call summaries,
// the notice). A key the provider refused
// or a model it does not offer is fixed in Settings > AI provider, not by
// waiting: the words become a link there (the page tells people who cannot
// change it who can).

/** Where the worker's messages send people to fix the company's AI. */
export const AI_SETTINGS = "Settings > AI provider";

/** Whether a failure is fixed in the company's AI settings (a refused key, a model not offered). */
export function fixedInSettings(text: string | null | undefined): boolean {
  return Boolean(text?.includes(AI_SETTINGS));
}

/** The worker's words end without a full stop (they are often used mid-sentence): one for text that follows. */
export function ended(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/** A worker's message without its last part when that sends people to Settings > AI provider (for that page itself). */
export function withoutSettingsPointer(text: string): string {
  const t = text.trim();
  const at = t.indexOf(AI_SETTINGS);
  if (at < 0) return t;
  const cut = Math.max(t.lastIndexOf(":", at), t.lastIndexOf("(", at));
  return cut > 0 ? t.slice(0, cut).trim() : t;
}

export function AiError({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  const at = text.indexOf(AI_SETTINGS);
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<a href="#/ai-provider">{AI_SETTINGS}</a>{text.slice(at + AI_SETTINGS.length)}</>;
}
