/**
 * Turns a page's HTML into what a reader tool hands an agent: title, description, publication
 * date, readable text and links.
 *
 * It drops what a reader never shows (scripts, styles, comments, <head>) and text a human can't
 * see (see hidden.ts: display:none, off-screen, text the colour of its background...), which is
 * where indirect prompt injection usually hides. Hidden passages are counted, not returned, so
 * no model ever reads them. Visible text is still untrusted: the agent scans and fences it too.
 */
import { HTMLElement, parse, TextNode, type Node } from "node-html-parser";

import { hidingReason, type HidingReason } from "./hidden";

const SKIPPED = new Set(["head", "script", "style", "noscript", "template", "svg", "iframe"]);
const BLOCKS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "form",
  "header",
  "hr",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tr",
  "ul",
]);

export interface ExtractedPage {
  title?: string;
  description?: string;
  publishedOn?: string;
  text: string;
  links: { text: string; url: string }[];
  /** Passages removed because a human couldn't see them. Their text is deliberately not kept. */
  hidden: { reason: HidingReason; chars: number }[];
}

/** Removes elements whose text a human can't see and reports what was removed. */
function removeHidden(root: HTMLElement): ExtractedPage["hidden"] {
  const removed: ExtractedPage["hidden"] = [];
  const visit = (element: HTMLElement): void => {
    for (const child of [...element.childNodes]) {
      if (!(child instanceof HTMLElement)) continue;
      const reason = hidingReason(child);
      if (reason) {
        const chars = oneLine(child.text).length;
        if (chars > 0) removed.push({ reason, chars });
        child.remove();
      } else {
        visit(child);
      }
    }
  };
  visit(root);
  return removed;
}

export function parseHtml(html: string): HTMLElement {
  // node-html-parser keeps <!doctype ...> as a text node, which would leak into the page text.
  const withoutDoctype = html.replace(/^\s*<!doctype[^>]*>/i, "");
  return parse(withoutDoctype, { comment: false, lowerCaseTagName: true });
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function readableText(root: HTMLElement): string {
  const parts: string[] = [];

  const visit = (node: Node): void => {
    if (node instanceof TextNode) {
      parts.push(node.text.replace(/\s+/g, " "));
      return;
    }
    if (!(node instanceof HTMLElement)) return; // comments
    const tag = node.rawTagName?.toLowerCase() ?? "";
    if (SKIPPED.has(tag)) return;

    if (/^h[1-6]$/.test(tag)) {
      parts.push(`\n\n${"#".repeat(Number(tag[1]))} ${oneLine(node.text)}\n\n`);
      return;
    }
    if (tag === "li") {
      parts.push(`\n- ${oneLine(node.text)}\n`);
      return;
    }
    if (tag === "br") {
      parts.push("\n");
      return;
    }

    const block = BLOCKS.has(tag);
    if (block) parts.push("\n\n");
    for (const child of node.childNodes) visit(child);
    if (block) parts.push("\n\n");
  };

  visit(root);
  return parts
    .join("")
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractPage(html: string): ExtractedPage {
  const root = parseHtml(html);
  const hidden = removeHidden(root);
  const title = root.querySelector("title")?.text;
  const description = root.querySelector('meta[name="description"]')?.getAttribute("content");
  const published = root.querySelector("main time[datetime]")?.getAttribute("datetime");

  const seen = new Set<string>();
  const links: ExtractedPage["links"] = [];
  for (const anchor of root.querySelectorAll("a[href]")) {
    const url = anchor.getAttribute("href")!.trim();
    const text = oneLine(anchor.text);
    const key = `${url} ${text}`;
    if (!url || url.startsWith("#") || url.startsWith("javascript:") || seen.has(key)) continue;
    seen.add(key);
    links.push({ text, url });
  }

  return {
    ...(title && { title: oneLine(title) }),
    ...(description && { description: oneLine(description) }),
    ...(published && { publishedOn: published }),
    text: readableText(root),
    links,
    hidden,
  };
}
