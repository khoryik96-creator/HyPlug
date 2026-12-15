import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { menu } from "../routes";
import { RECRUITER } from "../test-utils";
import { MainMenu } from "./MainMenu";

afterEach(cleanup);

describe("the top bar's pages", () => {
  it("shows the Dashboard as a house, still named Dashboard (1.199.2)", () => {
    render(<MainMenu routes={menu("main", [...RECRUITER, "pipeline:read"])} current="jobs" />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    const home = within(nav).getByRole("link", { name: "Dashboard" });
    expect(home.getAttribute("href")).toBe("#/");
    expect(home.getAttribute("title"), "its name on hover").toBe("Dashboard");
    expect(home.querySelector("svg")).not.toBeNull();
    expect(home.querySelector(".nav-icon-label")?.textContent, "its name, shown in the phone menu").toBe("Dashboard");
    expect(within(nav).getByRole("link", { name: "Jobs" }).querySelector("svg"), "the other pages keep their names").toBeNull();
  });

  it("hides the house's name on the bar and shows it in the phone menu", () => {
    const css = readFileSync(resolve(__dirname, "../theme.css"), "utf8");
    expect(css).toContain(".topbar nav a.nav-icon .nav-icon-label { display: none; }");
    expect(css).toContain(".topbar.menu-open nav a.nav-icon .nav-icon-label { display: inline; }");
  });
});
