import { cn } from "cn";
import { APP_DISPLAY_NAME } from "@/shared/brand";

type SeoUnoLogoProps = {
  className?: string;
  /** `full` is the wordmark (theme-aware). `icon` is the square R2d mark. */
  variant?: "full" | "icon";
  /**
   * Show the wordmark when the sidebar is expanded and the icon when it is in
   * icon-collapsed mode (`group-data-[collapsible=icon]`).
   */
  responsive?: boolean;
};

/**
 * Seo Uno brand mark. The full wordmark swaps by `data-theme`: the light-text
 * SVG on dark UI (`openseo-dark`) and the dark-text SVG on light UI (`openseo`).
 */
export function SeoUnoLogo({
  className,
  variant = "full",
  responsive = false,
}: SeoUnoLogoProps) {
  const mode = responsive ? "responsive" : variant;
  return (
    <span
      className={cn("seo-uno-logo", `seo-uno-logo--${mode}`, className)}
      role="img"
      aria-label={APP_DISPLAY_NAME}
    >
      <img
        className="seo-uno-logo-on-dark seo-uno-wordmark"
        src="/seo-uno-logo.svg"
        alt=""
      />
      <img
        className="seo-uno-logo-on-light seo-uno-wordmark"
        src="/seo-uno-logo-dark-text.svg"
        alt=""
      />
      <img className="seo-uno-logo-mark" src="/seo-uno-icon.svg" alt="" />
    </span>
  );
}
