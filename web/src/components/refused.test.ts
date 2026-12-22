import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ApiError } from "../api/client";
import { errorText, NAMED, notAllowed, refusedText } from "./refused";

const refused = (permission?: string) => new ApiError({ error: {
  code: "FORBIDDEN", message: "You do not have permission to do this.", requestId: "req_1", ...(permission ? { details: { permission } } : {}) } });

/** Each permission's description in the contract, which is what Roles & access lists. */
function descriptions(module: string): Record<string, string> {
  const yaml = readFileSync(join(process.cwd(), "..", "contracts", "modules", `${module}.yaml`), "utf8");
  return Object.fromEntries([...yaml.matchAll(/^ {4}([a-z_.]+:[a-z]+):\n {6}description: "?([^\n]+)/gm)].map((m) => [m[1] ?? "", m[2] ?? ""]));
}

describe("what a role may not do", () => {
  it("names the permission as Roles & access lists it", () => {
    expect(notAllowed("intake:create")).toBe("Your role can't import CVs. An admin can allow it in Settings › Roles & access (Import CVs).");
    for (const [permission, { name }] of Object.entries(NAMED)) {
      const said = descriptions(permission.split(/[.:]/)[0] ?? "")[permission];
      expect(said, `${permission} is in its module's contract`).toBeTruthy();
      expect(said?.startsWith(name), `${permission}: "${String(said)}" starts with "${name}"`).toBe(true);
    }
  });

  it("is said for a request refused for one of them; any other error is shown as it is", () => {
    expect(refusedText(refused("notes:update"))).toBe("Your role can't edit notes. An admin can allow it in Settings › Roles & access (Edit notes).");
    expect(refusedText(refused("notes.any:delete"))).toBe("Your role can't delete someone else's note. An admin can allow it in Settings › Roles & access (Delete anyone's notes).");
    expect(refusedText(refused()), "another refusal").toBeNull();
    expect(refusedText(refused("documents:delete"))).toBeNull();
    expect(refusedText(new ApiError({ error: { code: "CONFLICT_STALE_VERSION", message: "x", requestId: "r" } }))).toBeNull();
    expect(refusedText(null)).toBeNull();
    expect(errorText(refused("jobs:create"))).toBe("Your role can't add jobs. An admin can allow it in Settings › Roles & access (Add jobs).");
    expect(errorText(refused("documents:delete"))).toBe("You do not have permission to do this.");
    expect(errorText("offline")).toBe("offline");
  });
});
