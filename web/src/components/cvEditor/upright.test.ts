import { describe, expect, it } from "vitest";

import type { Cv } from "./pageText";
import { uprightLevels } from "./upright";

const cvOf = (...bullets: unknown[]): Cv => ({ work_experiences: [{ roles: [{ bullets }] }] });
const at = (text: string, level = 1) => ({ text, level });

describe("the depths of a CV formatted before 1.301.1", () => {
  it("stands numbered titles above their points again", () => {
    const cv = cvOf("Reports to the board", { heading: "Key achievements",
      bullets: ["New warehouse", "Opened it early", "Hired forty", "Order system", "Moved every order"] });
    expect(uprightLevels(cv, [at("new warehouse"), at("order system")]))
      .toEqual([at("opened it early"), at("hired forty"), at("moved every order")]);
    expect(uprightLevels(cv, [at("opened it early"), at("hired forty"), at("moved every order")]), "one read right stays")
      .toEqual([at("opened it early"), at("hired forty"), at("moved every order")]);
  });

  it("turns only the list that stands upside down", () => {
    const cv = cvOf("New warehouse", "Opened it early", "Order system", "Moved every order",
      { heading: "Duties", bullets: ["Stock", "Counted yearly"] });
    expect(uprightLevels(cv, [at("new warehouse"), at("order system"), at("counted yearly"), at("sql", 2)]))
      .toEqual([at("counted yearly"), at("sql", 2), at("opened it early"), at("moved every order")]);
  });

  it.each([
    ["points under lines at the edge", ["In charge of", "Stock", "Led", "Safety"], [0, 1, 0, 1]],
    ["one line a step in, first of its list", ["Stock", "Led", "Hired"], [1, 0, 0]],
    ["two lines a step in under one another", ["Stock", "Safety", "Led", "Shifts"], [1, 1, 0, 1]],
    ["a list of three depths", ["Stock", "Led", "Safety", "Hired"], [1, 0, 1, 2]],
    ["a list all a step in", ["Stock", "Safety"], [1, 1]],
  ])("leaves %s as it is", (_name, lines, depths) => {
    const levels = lines.map((line, i) => at(line.toLowerCase(), depths[i])).filter((l) => l.level > 0);
    expect(uprightLevels(cvOf(...lines), levels)).toEqual(levels);
  });

  it("takes a CV without jobs, or with a job without lines, as it is", () => {
    expect(uprightLevels({}, [at("stock")])).toEqual([at("stock")]);
    expect(uprightLevels({ work_experiences: [null, { roles: [null, { bullets: null }] }] }, [])).toEqual([]);
  });
});
