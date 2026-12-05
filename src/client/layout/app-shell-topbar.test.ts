import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/client/styles/seo-uno-logo.css", "utf8");
const shell = readFileSync("src/client/layout/AppShell.tsx", "utf8");

describe("desktop top bar", () => {
  it("keeps the sidebar toggle visible at 1280px (md and up)", () => {
    const afterFn = shell.split("function MobileTopBar")[1];
    expect(afterFn).toBeDefined();
    const className = afterFn.match(/<div className="([^"]+)"/)?.[1] ?? "";
    expect(className).toContain("seo-uno-mobile-topbar");
    expect(className).not.toContain("md:hidden");
    expect(afterFn).toMatch(/SidebarTrigger[^>]*aria-label="Toggle sidebar"/);

    const desktopBarRule =
      /@media \(min-width: 768px\)\s*\{[^}]*\.seo-uno-mobile-topbar\s*\{[^}]*display:\s*none/;
    expect(css).not.toMatch(desktopBarRule);
    expect(css).not.toMatch(
      /\.seo-uno-mobile-topbar\s*\{[^}]*display:\s*none\s*!important/,
    );
  });

  it("hides only the centered wordmark at md and up", () => {
    expect(css).toMatch(
      /@media \(min-width: 768px\)\s*\{\s*\.seo-uno-mobile-topbar-brand\s*\{[^}]*display:\s*none\s*!important/,
    );
  });
});
