// What a fix for a LinkedIn page that changed was checked on, and what it
// changes, in plain words (1.264.0): "Checked on 3 pages from 2 people that
// failed · 2 pages that worked still read the same". Where each place looks
// (selectors, or a recipe's steps) and how it did on each page are folded, for
// a developer.
import { Fragment, type ReactNode } from "react";

import type { Schemas } from "../api/client";
import { placeName } from "./companionReads";
import { recipeWords } from "./recipeWords";

type Change = Schemas["CompanionFixChange"];

const some = (n: number, one: string, more = `${one}s`) => `${String(n)} ${n === 1 ? one : more}`;

/** On how many of the pages of a kind every changed place was right (each only where it was looked for). */
function right(changes: Change[], worked: boolean): number {
  const pages = new Map<string, boolean>();
  for (const r of changes.flatMap((c) => c.results ?? [])) {
    if ((r.kind === "worked") === worked) pages.set(r.sample, (pages.get(r.sample) ?? true) && r.passed);
  }
  return [...pages.values()].filter(Boolean).length;
}

/** The fix's checks in one line, or nothing for one made before 1.264.0. */
export function evidenceText(fix: Schemas["CompanionFix"]): string | null {
  const { failingPages, rescuedPages, workingPages, reporters } = fix.evidence;
  const looked = failingPages + rescuedPages;
  if (looked === 0 || fix.changes.length === 0) return null;
  const good = right(fix.changes, false), same = right(fix.changes, true);
  const from = reporters > 1 ? ` from ${String(reporters)} people` : "";
  const now = good === looked ? `Right on ${looked === 1 ? "the page" : `all ${String(looked)} pages`} the read failed on${from}`
    : `Right on ${String(good)} of ${String(looked)} pages the read failed on${from}`;
  if (workingPages === 0) return `${now} · no page it worked on to compare with`;
  return `${now} · ${some(same, "page")} it worked on ${same === 1 ? "reads" : "read"} the same`;
}

export function FixEvidence({ fix }: { fix: Schemas["CompanionFix"] }) {
  const text = evidenceText(fix);
  return text && <p className="small muted linkedin-fix-evidence">{text}</p>;
}

function Looks({ selectors, recipes = [] }: { selectors: string[]; recipes?: Schemas["CompanionFindRecipe"][] }) {
  return (
    <>
      {selectors.map((s) => <Fragment key={s}><code>{s}</code> </Fragment>)}
      {recipes.map((r) => (
        <span key={JSON.stringify(r)} className="linkedin-fix-recipe">
          {recipeWords(r).map((p, i): ReactNode => typeof p === "string" ? p : <code key={i}>{p.css}</code>)}
        </span>
      ))}
    </>
  );
}

const PAGE: Record<Schemas["CompanionSampleKind"], string> = { failed: "a page that failed", rescued: "a page the companion coped with", worked: "a page that worked" };

/** "Company page name: 0 found → 1 found", with where it looks and each page's check folded. */
export function Changes({ changes }: { changes: Change[] }) {
  return (
    <ul className="linkedin-fix-changes">
      {changes.map((c) => (
        <li key={c.key}>
          {placeName(c.key)}: {c.foundBefore} found → <strong>{c.foundAfter} found</strong> on the page that failed
          <details className="small">
            <summary>Where it looks</summary>
            <p className="muted">Now: <Looks selectors={c.before} recipes={c.recipesBefore} /></p>
            <p>Suggested: <Looks selectors={c.after} recipes={c.recipesAfter} /></p>
            {c.results && c.results.length > 0 && (
              <ul className="linkedin-fix-results">
                {c.results.map((r) => (
                  <li key={r.sample} className={r.passed ? "ok" : "warning"}>
                    {r.passed ? "✓" : "✗"} {PAGE[r.kind]}: {r.passed ? `${String(r.found)} found` : r.check ?? "not right"}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </li>
      ))}
    </ul>
  );
}
