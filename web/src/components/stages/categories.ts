// The company's stage categories: what each stage falls under (1st, 2nd and
// Final Interview...), which reports count by and a candidate's stage tag
// shows. Each is one of the six kinds.
import { useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { stageCategoriesKey } from "../../api/keys";
import { OPEN_STAGES, STAGE } from "../../labels";

export type Category = Schemas["StageCategory"];
type Stage = Schemas["Stage"];

/** The company's stage categories (pipeline:read; enabled false for a role without it). */
export function useStageCategories(enabled = true) {
  return useQuery({ queryKey: stageCategoriesKey, queryFn: async () => unwrap(await api.GET("/v1/stage-categories")), staleTime: 60_000, enabled });
}

/** The categories grouped by kind, in order (kinds with none left out). */
export function byKind(cats: Category[]): { kind: Schemas["OpenStage"]; items: Category[] }[] {
  return OPEN_STAGES.map((kind) => ({ kind, items: cats.filter((c) => c.kind === kind) })).filter((g) => g.items.length > 0);
}

/**
 * What a candidate's stage is called: its category's name (when it has none
 * recorded, or one gone: the kind's standard one, keyed by the kind, else
 * the kind's first, as the server reads it), else the stage's own (closed,
 * or loading).
 */
export function stageName(stage: Stage, category: string | null | undefined, cats: Category[] | undefined): string {
  if (stage === "rejected" || stage === "withdrawn" || !cats) return STAGE[stage];
  const ofKind = cats.filter((c) => c.kind === stage);
  const own = ofKind.find((c) => c.key === category) ?? ofKind.find((c) => c.key === stage) ?? ofKind[0];
  return own?.label ?? STAGE[stage];
}

/**
 * The categories a person can have a target for: every one but those of the
 * submitted and placed kinds, which CVs sent and Placements already count.
 */
export function targetCategories(cats: Category[]): Category[] {
  return cats.filter((c) => c.kind !== "submitted" && c.kind !== "placed");
}
