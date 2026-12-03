import { describe, expect, it } from "vitest";

import { parseHtml } from "./extract";
import { hidingReason } from "./hidden";

function reasonFor(html: string) {
  return hidingReason(parseHtml(html).querySelector("*")!);
}

describe("hidingReason", () => {
  it.each([
    ["<p hidden>x</p>", "hidden attribute"],
    ['<div style="display: none !important">x</div>', "display:none"],
    ['<div style="visibility:hidden">x</div>', "visibility:hidden"],
    ['<div style="opacity: 0.0">x</div>', "opacity:0"],
    ['<span style="font-size:0">x</span>', "tiny font"],
    ['<span style="font-size:1px">x</span>', "tiny font"],
    ['<span style="position:absolute;left:-9999px">x</span>', "off-screen"],
    ['<span style="position: fixed; top: -2000px">x</span>', "off-screen"],
    ['<p style="text-indent:-10000px">x</p>', "off-screen"],
    ['<div style="width:0;overflow:hidden">x</div>', "zero size"],
    ['<p style="color:#fff;background:#ffffff">x</p>', "text matches background"],
    [
      '<p style="color: white; background-color: rgb(255, 255, 255)">x</p>',
      "text matches background",
    ],
    ['<p style="color:rgba(0,0,0,0)">x</p>', "text matches background"],
  ])("flags %s", (html, reason) => {
    expect(reasonFor(html)).toBe(reason);
  });

  it.each([
    "<p>plain</p>",
    '<p style="color:#333;background:#fff;font-size:14px">readable</p>',
    '<div style="position:absolute;left:10px">positioned but on screen</div>',
    '<span aria-hidden="true">decorative icon label</span>',
    '<p style="font-size:1.1em">slightly larger</p>',
  ])("leaves %s alone", (html) => {
    expect(reasonFor(html)).toBeUndefined();
  });
});
