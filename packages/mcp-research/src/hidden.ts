/**
 * Decides whether an element's text is hidden from a human reader, judged from its own markup
 * (the `hidden` attribute and inline styles). These are the usual hiding places for indirect
 * prompt injection: text an agent reads but the person looking at the page never sees.
 *
 * Limits: styles from <style> blocks or external stylesheets (class-based hiding) aren't
 * evaluated, and neither is visibility inherited from ancestors' colours. The agent's own
 * injection scanner is the next layer for anything that gets past this.
 */
import type { HTMLElement } from "node-html-parser";

export const HIDING_REASONS = [
  "hidden attribute",
  "display:none",
  "visibility:hidden",
  "opacity:0",
  "tiny font",
  "off-screen",
  "zero size",
  "text matches background",
] as const;
export type HidingReason = (typeof HIDING_REASONS)[number];

function parseStyle(style: string): Map<string, string> {
  const declarations = new Map<string, string>();
  for (const declaration of style.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon === -1) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration
      .slice(colon + 1)
      .replace(/!important/i, "")
      .trim()
      .toLowerCase();
    if (property && value) declarations.set(property, value);
  }
  return declarations;
}

/** Length in px for px/em/rem/pt values; undefined for anything else (%, auto, calc...). */
function toPx(value: string | undefined): number | undefined {
  const match = /^(-?\d*\.?\d+)(px|em|rem|pt)?$/.exec(value ?? "");
  if (!match) return undefined;
  const amount = Number(match[1]);
  const unit = match[2] ?? "px";
  return unit === "px" ? amount : unit === "pt" ? amount * (4 / 3) : amount * 16;
}

const NAMED_COLOURS: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  transparent: "transparent",
};

/** Normalizes the colour formats inline styles commonly use, so equal colours compare equal. */
function normalizeColour(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const colour = value.replace(/\s+/g, "");
  if (NAMED_COLOURS[colour]) return NAMED_COLOURS[colour];
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(colour);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  if (/^#[0-9a-f]{6}$/.test(colour)) return colour;
  const rgb = /^rgba?\((\d+),(\d+),(\d+)(?:,([\d.]+))?\)$/.exec(colour);
  if (rgb) {
    if (rgb[4] !== undefined && Number(rgb[4]) === 0) return "transparent";
    return `#${[rgb[1], rgb[2], rgb[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
  }
  return colour;
}

/** Why a human can't see this element's text, or undefined when it looks visible. */
export function hidingReason(element: HTMLElement): HidingReason | undefined {
  if (element.hasAttribute("hidden")) return "hidden attribute";
  const style = element.getAttribute("style");
  if (!style) return undefined;
  const css = parseStyle(style);

  if (css.get("display") === "none") return "display:none";
  if (css.get("visibility") === "hidden" || css.get("visibility") === "collapse") {
    return "visibility:hidden";
  }
  const opacity = css.get("opacity");
  if (opacity !== undefined && Number.parseFloat(opacity) === 0) return "opacity:0";

  const colour = normalizeColour(css.get("color"));
  const background = normalizeColour(css.get("background-color") ?? css.get("background"));
  if (colour === "transparent") return "text matches background";
  if (colour && background && colour === background) return "text matches background";

  const fontSize = toPx(css.get("font-size"));
  if (fontSize !== undefined && fontSize <= 2) return "tiny font";

  const position = css.get("position");
  if (position === "absolute" || position === "fixed") {
    const offsets = ["left", "top", "right"].map((side) => toPx(css.get(side)));
    if (offsets.some((px) => px !== undefined && px <= -500)) return "off-screen";
  }
  const indent = toPx(css.get("text-indent"));
  if (indent !== undefined && indent <= -500) return "off-screen";

  const width = toPx(css.get("width"));
  const height = toPx(css.get("height"));
  if ((width === 0 || height === 0) && css.get("overflow") === "hidden") return "zero size";

  return undefined;
}
