import { expect, it } from "vitest";

import { CV_TYPES } from "./DropZone";
import { JD_TYPES } from "./JdDrop";

it("offers iPhone pictures (HEIC) for CVs and job descriptions, as the server reads them (1.118.0)", () => {
  for (const types of [CV_TYPES, JD_TYPES]) {
    expect(types.split(",")).toEqual(expect.arrayContaining([".heic", ".heif", ".jpg", ".png", ".pdf"]));
  }
});
