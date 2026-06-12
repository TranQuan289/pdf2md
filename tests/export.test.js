import { describe, it, expect } from "vitest";
import { slugify, stripInline, buildToc, mdToHtml, mdToJson } from "../extension-pyodide/export.js";

// ─── stripInline ──────────────────────────────────────────────────────────────
describe("stripInline", () => {
  it("removes bold/italic/code markers", () => {
    expect(stripInline("**bold** and *italic* and `code`")).toBe("bold and italic and code");
  });
  it("reduces links to their text", () => {
    expect(stripInline("see [our site](https://x.io)")).toBe("see our site");
  });
  it("drops backslash escapes", () => {
    expect(stripInline("a\\*b")).toBe("a*b");
  });
});

// ─── slugify ──────────────────────────────────────────────────────────────────
describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    expect(slugify("Hello World")).toBe("hello-world");
  });
  it("keeps Vietnamese letters", () => {
    expect(slugify("Giới thiệu")).toBe("giới-thiệu");
  });
  it("strips punctuation", () => {
    expect(slugify("1. Tổng quan (v2)!")).toBe("1-tổng-quan-v2");
  });
  it("dedupes within a document via seen map", () => {
    const seen = {};
    expect(slugify("Intro", seen)).toBe("intro");
    expect(slugify("Intro", seen)).toBe("intro-1");
    expect(slugify("Intro", seen)).toBe("intro-2");
  });
  it("falls back to 'section' for marker-only text", () => {
    expect(slugify("***")).toBe("section");
  });
});

// ─── buildToc ─────────────────────────────────────────────────────────────────
describe("buildToc", () => {
  it("returns empty string when fewer than 2 headings", () => {
    expect(buildToc("# Only one\n\nbody")).toBe("");
  });
  it("builds nested list with anchor links", () => {
    const md = "# A\n\ntext\n\n## B\n\n## C";
    const toc = buildToc(md, { heading: "Contents" });
    expect(toc).toContain("## Contents");
    expect(toc).toContain("- [A](#a)");
    expect(toc).toContain("  - [B](#b)");
    expect(toc).toContain("  - [C](#c)");
  });
  it("matches slugs the HTML renderer assigns (dedupe order)", () => {
    const md = "# Intro\n\n# Intro";
    const toc = buildToc(md);
    expect(toc).toContain("(#intro)");
    expect(toc).toContain("(#intro-1)");
  });
  it("ignores # inside passthrough html tables", () => {
    const md = "# Real\n\n<table>\n<tr><td># not a heading</td></tr>\n</table>\n\n# Second";
    const toc = buildToc(md);
    expect(toc).toContain("- [Real](#real)");
    expect(toc).toContain("- [Second](#second)");
    expect(toc).not.toContain("not a heading");
  });
});

// ─── mdToHtml ─────────────────────────────────────────────────────────────────
describe("mdToHtml", () => {
  it("renders headings with id anchors", () => {
    const html = mdToHtml("# Giới thiệu");
    expect(html).toContain('<h1 id="giới-thiệu">Giới thiệu</h1>');
  });
  it("renders inline bold/italic/code/link", () => {
    const html = mdToHtml("See **bold**, *it*, `c`, and [site](https://x.io).");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>it</em>");
    expect(html).toContain("<code>c</code>");
    expect(html).toContain('<a href="https://x.io">site</a>');
  });
  it("HTML-escapes text content (no script injection)", () => {
    const html = mdToHtml("a <script>alert(1)</script> b");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
  it("never emits a javascript: anchor (renders link text only)", () => {
    const html = mdToHtml("click [here](javascript:alert(1)) now");
    expect(html).not.toContain('href="javascript');
    expect(html).not.toContain("<a ");
    expect(html).toContain("here");
  });
  it("renders bullet and ordered lists", () => {
    expect(mdToHtml("- a\n- b")).toContain("<ul>\n<li>a</li>\n<li>b</li>\n</ul>");
    expect(mdToHtml("1. a\n2. b")).toContain("<ol>\n<li>a</li>\n<li>b</li>\n</ol>");
  });
  it("renders pipe tables, skipping the separator row", () => {
    const html = mdToHtml("| A | B |\n| --- | --- |\n| 1 | 2 |");
    expect(html).toContain("<th>A</th>");
    expect(html).toContain("<td>1</td>");
    expect(html).not.toContain("---");
  });
  it("passes through converter <table> blocks unchanged", () => {
    const md = "<table>\n<tr><td>x</td></tr>\n</table>";
    expect(mdToHtml(md)).toContain("<tr><td>x</td></tr>");
  });
  it("renders 4-space code blocks", () => {
    expect(mdToHtml("    let x = 1;")).toContain("<pre><code>let x = 1;</code></pre>");
  });
  it("keeps literal asterisks that were backslash-escaped", () => {
    expect(mdToHtml("a\\*b")).toContain("<p>a*b</p>");
  });
  it("wraps a full HTML document with the given title", () => {
    const html = mdToHtml("# x", { title: "report" });
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<title>report</title>");
  });
});

// ─── mdToJson ─────────────────────────────────────────────────────────────────
describe("mdToJson", () => {
  it("captures source/pages and a toc array", () => {
    const j = mdToJson("# A\n\n## B", { source: "r.pdf", pages: 3 });
    expect(j.source).toBe("r.pdf");
    expect(j.pages).toBe(3);
    expect(j.toc).toEqual([
      { level: 1, text: "A", slug: "a" },
      { level: 2, text: "B", slug: "b" },
    ]);
  });
  it("emits heading/paragraph/list/code blocks", () => {
    const j = mdToJson("# H\n\npara text\n\n- a\n- b\n\n    code line");
    const types = j.blocks.map((b) => b.type);
    expect(types).toEqual(["heading", "paragraph", "list", "code"]);
    expect(j.blocks[2]).toEqual({ type: "list", ordered: false, items: ["a", "b"] });
    expect(j.blocks[3]).toEqual({ type: "code", text: "code line" });
  });
  it("parses pipe tables into rows", () => {
    const j = mdToJson("| A | B |\n| --- | --- |\n| 1 | 2 |");
    expect(j.blocks[0]).toEqual({
      type: "table",
      format: "markdown",
      rows: [
        ["A", "B"],
        ["1", "2"],
      ],
    });
  });
  it("keeps complex html tables as a raw html string", () => {
    const md = "<table>\n<tr><td>x</td></tr>\n</table>";
    const j = mdToJson(md);
    expect(j.blocks[0].type).toBe("table");
    expect(j.blocks[0].format).toBe("html");
    expect(j.blocks[0].html).toContain("<td>x</td>");
  });
  it("strips inline markers from text fields", () => {
    const j = mdToJson("**bold** paragraph");
    expect(j.blocks[0]).toEqual({ type: "paragraph", text: "bold paragraph" });
  });
});
