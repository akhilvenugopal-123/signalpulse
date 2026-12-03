/**
 * Turns a page's HTML into what a reader tool hands an agent: title, description, publication
 * date, readable text and links.
 *
 * It drops what a reader never shows (scripts, styles, comments, <head>) but does NOT judge
 * whether visible-looking text is really visible: CSS-hidden or white-on-white text passes
 * through. Treating page text as untrusted is the agent's job (the sanitizer, step 6), exactly
 * as it would be with a real web reader.
 */
import { HTMLElement, parse, TextNode, type Node } from "node-html-parser";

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
  };
}
