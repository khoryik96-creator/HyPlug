// Very many files dropped at once on Import profiles (1.254.13): when reading
// them with the company's AI would take more than a quarter of what is left
// of the month, say so before anything starts, and offer the free rules.
import { api, type Schemas, unwrap } from "../api/client";
import { aboutTokens } from "../pages/aiUsage/format";

export type AiUse = Schemas["CvImportAiUse"];

/** The fewest files ever asked about (as the API: under these it never asks). */
const ASK_FROM = 20;

/** What reading files files would take, when that is worth asking about; null: start at once. */
export async function aiUseToAsk(files: number): Promise<AiUse | null> {
  if (files < ASK_FROM) return null;
  const use = unwrap(await api.GET("/v1/cv-imports/ai-use", { params: { query: { files } } }));
  return use.ask ? use : null;
}

/** "about 1,500,000 tokens: 75% of the month's AI, and 90% of what is left of it". */
export function aiUseText(use: AiUse): string {
  const left = use.percentOfLeft >= 100 ? "all that is left of it" : `${use.percentOfLeft}% of what is left of it`;
  const month = use.percentOfMonth === null ? left.replace("of it", "of this month's AI")
    : use.percentOfMonth > 100 ? `more than a whole month's AI, and ${left}` : `${use.percentOfMonth}% of the month's AI, and ${left}`;
  return `about ${aboutTokens(use.tokens)} tokens: ${month}`;
}

export function ImportAiQuestion({ files, use, onChoose, onCancel }: {
  files: number; use: AiUse; onChoose: (freeRules: boolean) => void; onCancel: () => void;
}) {
  return (
    <div className="dup-ask" role="alertdialog" aria-label="Read them with the AI?">
      <p><strong>Read {files.toLocaleString("en-GB")} files with the AI?</strong> That takes {aiUseText(use)}. Bola, fit scores and everything else share it.</p>
      <p className="small">HyPlug&apos;s free rules can read them instead, and any one of them can be read again with the AI later.</p>
      <div className="row">
        <button type="button" className="primary" onClick={() => { onChoose(true); }}>Read by the free rules</button>
        <button type="button" onClick={() => { onChoose(false); }}>Read with the AI</button>
        <button type="button" className="link" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
