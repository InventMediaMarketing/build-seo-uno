import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const themeSrc = readFileSync("src/client/lib/theme.ts", "utf8");
const rootSrc = readFileSync("src/routes/__root.tsx", "utf8");

describe("default theme", () => {
  it("defaults to dark, not the OS scheme", () => {
    expect(themeSrc).toContain(
      'export const DEFAULT_THEME_PREFERENCE: ThemePreference = "dark"',
    );
    expect(themeSrc).toContain(
      "export const DEFAULT_THEME_NAME = DARK_THEME_NAME",
    );
    expect(themeSrc).toMatch(
      /if \(typeof window === "undefined"\) \{\s*return DEFAULT_THEME_PREFERENCE;/,
    );
    expect(themeSrc).toMatch(
      /return DEFAULT_THEME_PREFERENCE;\s*\}\s*catch \{\s*return DEFAULT_THEME_PREFERENCE;/,
    );
    expect(themeSrc).toContain("() => DEFAULT_THEME_PREFERENCE");
  });

  it("sets dark on the pre-hydration script when nothing is saved", () => {
    const script = themeSrc.slice(
      themeSrc.indexOf("export const themePreferenceInitScript"),
    );
    // Unsaved default is DEFAULT_THEME_NAME (dark). System still uses matchMedia.
    expect(script).toContain('else if (p === "system")');
    expect(script).toContain("else t = ${JSON.stringify(DEFAULT_THEME_NAME)}");
    const afterSystem = script.split('else if (p === "system")')[1];
    const defaultBranch = afterSystem.split("else t =")[1];
    expect(defaultBranch).toContain("DEFAULT_THEME_NAME");
    expect(defaultBranch.split("catch")[0]).not.toContain("matchMedia");
  });

  it("falls back to dark if the init script throws", () => {
    const script = themeSrc.slice(
      themeSrc.indexOf("export const themePreferenceInitScript"),
    );
    const catchBlock = script.split("catch")[1];
    expect(catchBlock).toContain(
      'setAttribute("data-theme", ${JSON.stringify(DEFAULT_THEME_NAME)})',
    );
    expect(catchBlock).not.toContain("LIGHT_THEME_NAME");
  });

  it("SSR html defaults to the dark theme attribute", () => {
    expect(rootSrc).toMatch(/<html[\s\S]*data-theme="openseo-dark"/);
  });
});
