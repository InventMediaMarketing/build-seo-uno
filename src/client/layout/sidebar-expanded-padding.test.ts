import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/client/styles/seo-uno-logo.css", "utf8");

describe("expanded sidebar horizontal padding", () => {
  it("restores the v1 inset on the expanded sidebar only", () => {
    expect(css).toMatch(
      /\[data-slot="sidebar"\]\[data-state="expanded"\] \[data-sidebar="header"\]\s*\{[^}]*padding-left:\s*12px/,
    );
    expect(css).toMatch(
      /\[data-slot="sidebar"\]\[data-state="expanded"\] \.seo-uno-sidebar-brand\s*\{[^}]*padding-left:\s*4px/,
    );
    expect(css).toMatch(
      /\[data-slot="sidebar"\]\[data-state="expanded"\] \[data-sidebar="group"\],[^}]*padding-left:\s*8px/,
    );
  });

  it("only zeroes horizontal padding in the collapsed icon rail", () => {
    const zeroBlocks = [
      ...css.matchAll(
        /([^{}]*)\{[^}]*padding-left:\s*0\s*;[^}]*padding-right:\s*0/g,
      ),
    ];
    expect(zeroBlocks.length).toBeGreaterThan(0);
    for (const match of zeroBlocks) {
      const selector = match[1] ?? "";
      expect(selector).toContain('[data-state="collapsed"]');
      expect(selector).toContain('[data-collapsible="icon"]');
      expect(selector).not.toContain('[data-state="expanded"]');
    }
  });
});
