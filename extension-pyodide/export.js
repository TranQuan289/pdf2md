// Pure, dependency-free transforms from the converter's Markdown into a Table
// of Contents, HTML, and structured JSON. No chrome/DOM access so it can be
// unit-tested directly. All formats are derived from the Markdown string the
// Pyodide converter already returns — nothing here re-parses the PDF.

// ── Inline helpers ────────────────────────────────────────────────────────────

// Strip inline Markdown markers, leaving plain text (for slugs and TOC labels).
export function stripInline(s) {
  return (s || "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // [text](url) → text
    .replace(/`+/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\\([\\`*_[\]])/g, "$1") // drop backslash escapes
    .trim();
}

// GitHub-style slug: lowercase, keep Unicode letters/digits (incl. Vietnamese),
// drop punctuation, spaces→hyphens. `seen` dedupes within a document.
export function slugify(text, seen) {
  let base = stripInline(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
  if (!base) base = "section";
  if (!seen) return base;
  let slug = base;
  let i = 1;
  while (seen[slug]) slug = `${base}-${i++}`;
  seen[slug] = true;
  return slug;
}

const HEADING_RE = /^(#{1,4})\s+(.+?)\s*$/;

// Collect headings, skipping passthrough <table> blocks and indented code.
function collectHeadings(markdown) {
  const lines = markdown.split("\n");
  const heads = [];
  const seen = {};
  let inTable = false;
  for (const line of lines) {
    if (/^\s*<table\b/.test(line)) inTable = true;
    if (inTable) {
      if (/<\/table>/.test(line)) inTable = false;
      continue;
    }
    if (/^\s{4}/.test(line)) continue; // code block
    const m = HEADING_RE.exec(line);
    if (!m) continue;
    const text = m[2];
    heads.push({ level: m[1].length, text: stripInline(text), slug: slugify(text, seen) });
  }
  return heads;
}

// ── Table of Contents ─────────────────────────────────────────────────────────

export function buildToc(markdown, { heading = "Table of contents" } = {}) {
  const heads = collectHeadings(markdown);
  if (heads.length < 2) return "";
  const min = Math.min(...heads.map((h) => h.level));
  const lines = [`## ${heading}`, ""];
  for (const h of heads) {
    lines.push(`${"  ".repeat(h.level - min)}- [${h.text}](#${h.slug})`);
  }
  return lines.join("\n");
}

// ── Inline → HTML ─────────────────────────────────────────────────────────────

function escapeHtml(s) {
  return (s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const SAFE_URL = /^(https?:|mailto:|#|\/|\.\/|\.\.\/)/i;
const ESC_CHARS = ["\\", "`", "*", "_", "[", "]"];
const PUA = 0xe000; // private-use base for protecting backslash escapes

function inlineHtml(raw) {
  // Protect backslash escapes so markers in literal text aren't parsed as
  // emphasis; restore them once marker parsing is done.
  let s = (raw || "").replace(/\\([\\`*_[\]])/g, (_m, c) =>
    String.fromCharCode(PUA + ESC_CHARS.indexOf(c))
  );
  s = escapeHtml(s);
  // code spans (fences of one-or-more backticks)
  s = s.replace(/(`+)([^`]+?)\1/g, (_m, _f, code) => `<code>${code.trim()}</code>`);
  // links [text](url) — unsafe schemes (javascript:, data:) render as text only
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text, url) =>
    SAFE_URL.test(url) ? `<a href="${escapeHtml(url)}">${text}</a>` : text
  );
  // bold then italic
  s = s.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*([^*]+?)\*/g, "<em>$1</em>");
  // restore protected literals
  for (let k = 0; k < ESC_CHARS.length; k++) {
    s = s.split(String.fromCharCode(PUA + k)).join(ESC_CHARS[k]);
  }
  return s;
}

function splitRow(line) {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
}

const isSepRow = (line) => /^\|?[\s:|-]+\|?$/.test(line) && line.includes("-");

// ── Markdown → HTML document ──────────────────────────────────────────────────

export function mdToHtml(markdown, { title = "PDF to MD" } = {}) {
  const lines = (markdown || "").split("\n");
  const seen = {};
  const out = [];
  let i = 0;
  const n = lines.length;

  while (i < n) {
    const line = lines[i];

    if (/^\s*<table\b/.test(line)) {
      const buf = [];
      while (i < n) {
        buf.push(lines[i]);
        if (/<\/table>/.test(lines[i])) {
          i++;
          break;
        }
        i++;
      }
      out.push(buf.join("\n")); // converter already HTML-escapes cell text
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const h = HEADING_RE.exec(line);
    if (h) {
      const lvl = h[1].length;
      out.push(`<h${lvl} id="${slugify(h[2], seen)}">${inlineHtml(h[2])}</h${lvl}>`);
      i++;
      continue;
    }

    if (/^\s{4}\S/.test(line)) {
      const buf = [];
      while (i < n && /^\s{4}/.test(lines[i])) {
        buf.push(lines[i].slice(4));
        i++;
      }
      out.push(`<pre><code>${escapeHtml(buf.join("\n"))}</code></pre>`);
      continue;
    }

    if (/^[-*] /.test(line)) {
      const buf = [];
      while (i < n && /^[-*] /.test(lines[i])) {
        buf.push(`<li>${inlineHtml(lines[i].slice(2))}</li>`);
        i++;
      }
      out.push(`<ul>\n${buf.join("\n")}\n</ul>`);
      continue;
    }

    if (/^\d+\.\s/.test(line)) {
      const buf = [];
      while (i < n && /^\d+\.\s/.test(lines[i])) {
        buf.push(`<li>${inlineHtml(lines[i].replace(/^\d+\.\s/, ""))}</li>`);
        i++;
      }
      out.push(`<ol>\n${buf.join("\n")}\n</ol>`);
      continue;
    }

    if (/^\|.*\|\s*$/.test(line)) {
      const rows = [];
      while (i < n && /^\|.*\|\s*$/.test(lines[i])) {
        rows.push(lines[i]);
        i++;
      }
      const cells = rows.filter((r) => !isSepRow(r)).map(splitRow);
      if (cells.length) {
        const head = cells[0];
        const body = cells.slice(1);
        const thead = `<thead><tr>${head.map((c) => `<th>${inlineHtml(c)}</th>`).join("")}</tr></thead>`;
        const tbody = body
          .map((r) => `<tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join("")}</tr>`)
          .join("\n");
        out.push(`<table>\n${thead}\n<tbody>\n${tbody}\n</tbody>\n</table>`);
      }
      continue;
    }

    // paragraph: gather consecutive plain lines
    const buf = [];
    while (
      i < n &&
      lines[i].trim() &&
      !/^\s*<table\b/.test(lines[i]) &&
      !HEADING_RE.test(lines[i]) &&
      !/^\s{4}\S/.test(lines[i]) &&
      !/^[-*] /.test(lines[i]) &&
      !/^\d+\.\s/.test(lines[i]) &&
      !/^\|.*\|\s*$/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    out.push(`<p>${inlineHtml(buf.join(" "))}</p>`);
  }

  const css =
    "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;" +
    "max-width:820px;margin:2rem auto;padding:0 1rem;line-height:1.6;color:#1a1a1a}" +
    "table{border-collapse:collapse;margin:1rem 0}td,th{border:1px solid #cbd5e1;padding:4px 8px}" +
    "th{background:#f1f5f9}code{background:#f1f5f9;padding:1px 4px;border-radius:4px}" +
    "pre{background:#f1f5f9;padding:8px 12px;border-radius:6px;overflow:auto}" +
    "@media(prefers-color-scheme:dark){body{background:#0f172a;color:#e2e8f0}" +
    "td,th{border-color:#334155}th,code,pre{background:#1e293b}}";

  return (
    `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<title>${escapeHtml(title)}</title>\n<style>${css}</style>\n</head>\n<body>\n` +
    out.join("\n") +
    `\n</body>\n</html>\n`
  );
}

// ── Markdown → structured JSON ────────────────────────────────────────────────

export function mdToJson(markdown, { source = null, pages = null } = {}) {
  const lines = (markdown || "").split("\n");
  const seen = {};
  const blocks = [];
  const toc = [];
  let i = 0;
  const n = lines.length;

  while (i < n) {
    const line = lines[i];

    if (/^\s*<table\b/.test(line)) {
      const buf = [];
      while (i < n) {
        buf.push(lines[i]);
        if (/<\/table>/.test(lines[i])) {
          i++;
          break;
        }
        i++;
      }
      blocks.push({ type: "table", format: "html", html: buf.join("\n") });
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    const h = HEADING_RE.exec(line);
    if (h) {
      const slug = slugify(h[2], seen);
      const text = stripInline(h[2]);
      blocks.push({ type: "heading", level: h[1].length, text, slug });
      toc.push({ level: h[1].length, text, slug });
      i++;
      continue;
    }

    if (/^\s{4}\S/.test(line)) {
      const buf = [];
      while (i < n && /^\s{4}/.test(lines[i])) {
        buf.push(lines[i].slice(4));
        i++;
      }
      blocks.push({ type: "code", text: buf.join("\n") });
      continue;
    }

    if (/^[-*] /.test(line)) {
      const items = [];
      while (i < n && /^[-*] /.test(lines[i])) {
        items.push(stripInline(lines[i].slice(2)));
        i++;
      }
      blocks.push({ type: "list", ordered: false, items });
      continue;
    }

    if (/^\d+\.\s/.test(line)) {
      const items = [];
      while (i < n && /^\d+\.\s/.test(lines[i])) {
        items.push(stripInline(lines[i].replace(/^\d+\.\s/, "")));
        i++;
      }
      blocks.push({ type: "list", ordered: true, items });
      continue;
    }

    if (/^\|.*\|\s*$/.test(line)) {
      const rows = [];
      while (i < n && /^\|.*\|\s*$/.test(lines[i])) {
        rows.push(lines[i]);
        i++;
      }
      const cells = rows.filter((r) => !isSepRow(r)).map((r) => splitRow(r).map(stripInline));
      blocks.push({ type: "table", format: "markdown", rows: cells });
      continue;
    }

    const buf = [];
    while (
      i < n &&
      lines[i].trim() &&
      !/^\s*<table\b/.test(lines[i]) &&
      !HEADING_RE.test(lines[i]) &&
      !/^\s{4}\S/.test(lines[i]) &&
      !/^[-*] /.test(lines[i]) &&
      !/^\d+\.\s/.test(lines[i]) &&
      !/^\|.*\|\s*$/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    blocks.push({ type: "paragraph", text: stripInline(buf.join(" ")) });
  }

  return { source, pages, toc, blocks };
}
