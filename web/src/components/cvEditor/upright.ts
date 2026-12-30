// The bullets' depths of a formatted CV made before 1.301.1, put right as its
// page opens. Such a CV kept its numbered titles upside down: "1. Project"
// a step in, the points under it at the edge.
import { type Cv, type Level, levelsByKey, matchKey } from "./pageText";

const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);

/** Each role's lines as they stand under one another: a heading starts the next list. */
function drawnLists(cv: Cv): string[][] {
  const lists: string[][] = [];
  for (const job of listOf(cv.work_experiences)) {
    for (const role of listOf((job as { roles?: unknown } | null)?.roles)) {
      let lines: string[] = [];
      lists.push(lines);
      for (const item of listOf((role as { bullets?: unknown } | null)?.bullets)) {
        if (typeof item === "string") lines.push(matchKey(item));
        else {
          lines = listOf((item as { bullets?: unknown } | null)?.bullets).filter((b) => typeof b === "string").map(matchKey);
          lists.push(lines);
        }
      }
    }
  }
  return lists;
}

/**
 * Two or more single lines a step in, the first of them opening the list, and
 * lines at the edge between them: nobody makes a list so by hand.
 */
function upsideDown(depths: number[]): boolean {
  return depths[0] === 1
    && depths.filter((d) => d === 1).length > 1
    && depths.every((d, i) => d === 0 || (d === 1 && depths[i + 1] !== 1));
}

/** The depths with every list that stands upside down turned round; the others as they are. */
export function uprightLevels(cv: Cv, levels: readonly Level[]): Level[] {
  const depth = levelsByKey(levels);
  const turned = new Map(depth);
  for (const lines of drawnLists(cv)) {
    const depths = lines.map((line) => depth.get(line) ?? 0);
    if (upsideDown(depths)) lines.forEach((line, i) => turned.set(line, depths[i] === 1 ? 0 : 1));
  }
  return [...turned].filter(([, level]) => level > 0).map(([text, level]) => ({ text, level }));
}
