// Generate Chrome Web Store assets for PDF to MD.
//
// The popup is static HTML, so (unlike compress-pdf's React+Playwright setup)
// we render each "scene" as a complete 1280x800 marketing page: the popup is
// embedded inline via an <iframe srcdoc> (so popup.css stays unscoped, exactly
// as in the real popup) on a branded gradient stage. Headless Google Chrome
// screenshots the whole window at 2x, then macOS `sips` enforces the exact
// Web Store dimensions.
//
// Run:  node scripts/screenshots.mjs   (outputs to store-assets/)

import { mkdir, readFile, rm } from "node:fs/promises";
import { writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const EXT = resolve(ROOT, "extension-pyodide");
const OUT = resolve(ROOT, "store-assets");
const TMP = resolve(OUT, ".tmp");
// Override with CHROME=/path/to/chrome if your binary lives elsewhere.
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

// This generator is macOS-only (headless Chrome screenshot + the `sips` resizer).
if (process.platform !== "darwin") {
  console.error("screenshots.mjs requires macOS (uses `sips` and the macOS Chrome path).");
  process.exit(1);
}
if (!existsSync(CHROME)) {
  console.error(`Chrome not found at "${CHROME}". Set CHROME=/path/to/chrome and retry.`);
  process.exit(1);
}

const popupCss = await readFile(resolve(EXT, "popup.css"), "utf8");
const iconB64 = (await readFile(resolve(EXT, "icons/icon128.png"))).toString("base64");
const ICON = `data:image/png;base64,${iconB64}`;

const FILE = "Quarterly-Report.pdf";
const PREVIEW = `# Quarterly Report

The **Q2 results** show *strong growth* across every
region — see the [full dataset](https://example.com).

| Region | Revenue |   Δ   |
| ------ | ------- | ----- |
| APAC   | 1,240   | +12%  |
| EMEA   |   980   |  +7%  |`;

// Deterministic theme: the bundled popup.css flips to dark under
// prefers-color-scheme, which depends on the host OS. Append an override so the
// screenshot theme is fixed regardless of where this script runs.
const FORCE_LIGHT = `@media (prefers-color-scheme:dark){
  body{background:#fafafa;color:#1a1a1a}
  #info,#preview{background:#fff;border-color:#e5e5e5}
  .label,.hint{color:#6b7280}#preview{color:#334155}.bar{background:#e5e7eb}
  button.secondary{background:#f1f5f9;color:#0f172a;border-color:#cbd5e1}
  button:disabled{background:#d1d5db;color:#fff}
  footer{border-color:#e5e5e5;color:#6b7280}}`;
const FORCE_DARK = `body{background:#0f172a;color:#e2e8f0}
  #info,#preview{background:#1e293b;border-color:#334155}
  .label,.hint{color:#94a3b8}#preview{color:#cbd5e1}.bar{background:#334155}
  button.secondary{background:#1e293b;color:#e2e8f0;border-color:#475569}
  button:disabled{background:#475569;color:#94a3b8}
  footer{border-color:#334155;color:#94a3b8}`;

// ── popup markup per scene (the real popup's header/main/footer) ─────────────
function popup(scene, scheme = "light") {
  const info = (status, hint = "") => `
    <div id="info">
      <div class="row"><span class="label">File:</span> <span id="filename">${FILE}</span></div>
      <div class="row"><span class="label">Status:</span> <span id="status">${status}</span></div>
      <div id="hint" class="hint">${hint}</div>
    </div>`;
  const head = `<header><h1>PDF to MD</h1>
    <p class="tag">Runs 100% locally · No uploads · Your files stay private</p></header>`;
  const foot = `<footer><a>with ❤ by <strong>Poji</strong></a></footer>`;

  let main;
  if (scene === "ready") {
    main = `<main>${info("Ready.")}
      <button id="convert">Convert to .md</button></main>`;
  } else if (scene === "converting") {
    main = `<main>${info("Converting…")}
      <div class="bar"><div class="bar-fill"></div></div>
      <button id="convert" disabled aria-disabled="true">Convert to .md</button></main>`;
  } else {
    // result
    main = `<main>${info("Done — 12 pages, 4 tables, 18,432 chars.")}
      <div id="result">
        <pre id="preview">${PREVIEW.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</pre>
        <div class="actions">
          <button id="download">Download .md</button>
          <button id="copy" class="secondary">Copy</button>
        </div>
      </div></main>`;
  }
  const override = scheme === "dark" ? FORCE_DARK : FORCE_LIGHT;
  return `<!doctype html><html><head><meta charset="utf8"><style>${popupCss}\n${override}</style></head><body>${head}${main}${foot}</body></html>`;
}

const STAGE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.stage{width:100%;height:100%;display:flex;align-items:center;gap:64px;padding:0 90px;
  background:radial-gradient(120% 120% at 0% 0%,#0ea5e9 0%,#3b82f6 45%,#6366f1 100%);color:#fff;overflow:hidden;position:relative}
.stage::after{content:"";position:absolute;inset:0;background:
  radial-gradient(40% 50% at 85% 15%,rgba(255,255,255,.18),transparent 70%);pointer-events:none}
.left{flex:1;max-width:640px;z-index:1}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:28px}
.brand img{width:52px;height:52px;border-radius:13px;box-shadow:0 6px 20px rgba(2,6,23,.35)}
.brand .name{font-size:22px;font-weight:700;letter-spacing:.2px}
h2{font-size:52px;line-height:1.08;font-weight:800;letter-spacing:-1px;margin-bottom:20px}
h2 .accent{color:#e0f2fe}
p.sub{font-size:21px;line-height:1.5;opacity:.92;max-width:560px;margin-bottom:28px}
.chips{display:flex;flex-wrap:wrap;gap:10px}
.chip{font-size:15px;font-weight:600;background:rgba(255,255,255,.16);
  border:1px solid rgba(255,255,255,.28);padding:8px 14px;border-radius:999px;backdrop-filter:blur(4px)}
.right{z-index:1;display:flex;align-items:center;justify-content:center}
.card{border-radius:16px;overflow:hidden;box-shadow:0 30px 70px rgba(2,6,23,.45),0 0 0 1px rgba(255,255,255,.4)}
.card iframe{width:340px;border:0;display:block;background:#fafafa}`;

function stage({ heading, sub, chips, scene, scheme = "light", popupH = 240 }) {
  const doc = popup(scene, scheme);
  return `<!doctype html><html><head><meta charset="utf8"><style>${STAGE_CSS}</style></head>
<body><div class="stage">
  <div class="left">
    <div class="brand"><img src="${ICON}" alt=""><span class="name">PDF to MD</span></div>
    <h2>${heading}</h2>
    <p class="sub">${sub}</p>
    <div class="chips">${chips.map((c) => `<span class="chip">${c}</span>`).join("")}</div>
  </div>
  <div class="right"><div class="card"><iframe id="pp" style="height:${popupH}px"></iframe></div></div>
</div>
<script>
  var f=document.getElementById('pp');
  f.srcdoc=${JSON.stringify(doc)};
  function fit(){try{f.style.height=f.contentDocument.body.scrollHeight+'px';}catch(e){}}
  f.addEventListener('load',fit);setTimeout(fit,120);setTimeout(fit,400);
</script>
</body></html>`;
}

// Small promo tile (440x280): centred lockup.
function tile({ tag }) {
  return `<!doctype html><html><head><meta charset="utf8"><style>${STAGE_CSS}
  .stage{flex-direction:column;justify-content:center;gap:18px;padding:0 28px;text-align:center}
  .brand{flex-direction:column;margin:0;gap:14px}
  .brand img{width:108px;height:108px;border-radius:26px}
  .brand .name{font-size:44px;font-weight:800}
  p.tag{font-size:19px;line-height:1.4;opacity:.92;max-width:100%}
  </style></head>
  <body><div class="stage">
    <div class="brand"><img src="${ICON}" alt=""><span class="name">PDF to MD</span></div>
    <p class="tag">${tag}</p>
  </div></body></html>`;
}

// Wide marquee (1400x560): brand lockup + feature checklist, centred as a group.
function marquee({ tagline, feats }) {
  return `<!doctype html><html><head><meta charset="utf8"><style>${STAGE_CSS}
  .stage{gap:72px;padding:0 64px;justify-content:center}
  .left{flex:0 0 auto;max-width:none;display:flex;flex-direction:column;align-items:flex-start}
  .brand{margin-bottom:18px}
  .brand img{width:112px;height:112px;border-radius:28px}
  .brand .name{font-size:48px;font-weight:800}
  .mq-tag{font-size:21px;line-height:1.4;opacity:.92;max-width:430px}
  .feats{display:flex;flex-direction:column;gap:20px}
  .feat{display:flex;align-items:center;gap:14px;font-size:25px;font-weight:600}
  .feat .tick{flex:0 0 auto;width:38px;height:38px;border-radius:50%;background:rgba(255,255,255,.18);
    border:1px solid rgba(255,255,255,.45);display:flex;align-items:center;justify-content:center;font-size:20px}
  </style></head>
  <body><div class="stage">
    <div class="left">
      <div class="brand"><img src="${ICON}" alt=""><span class="name">PDF to MD</span></div>
      <p class="mq-tag">${tagline}</p>
    </div>
    <div class="feats">${feats.map((f) => `<div class="feat"><span class="tick">✓</span>${f}</div>`).join("")}</div>
  </div></body></html>`;
}

function shoot(html, name, w, h) {
  const htmlPath = resolve(TMP, `${name}.html`);
  const png = resolve(OUT, `${name}.png`);
  // Chrome enforces a ~500px minimum window width; a narrower window clamps the
  // viewport and pushes centred content sideways. For small targets we zoom the
  // whole design up into a wide-enough window (the zoomed layout viewport stays
  // w wide, so sizes are preserved), then sips back down to the exact target.
  const k = Math.max(1, Math.ceil(560 / w));
  if (k > 1) html = html.replace("</head>", `<style>html{zoom:${k}}</style></head>`);
  writeFileSync(htmlPath, html);
  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=2",
      `--window-size=${w * k},${h * k}`,
      "--virtual-time-budget=1500",
      `--screenshot=${png}`,
      `file://${htmlPath}`,
    ],
    { stdio: "pipe" }
  );
  execFileSync("sips", ["-z", String(h), String(w), png, "--out", png], { stdio: "pipe" });
  console.log(`✓ ${name}.png  ${w}x${h}`);
}

// Marketing copy per locale (the popup card itself stays in the real English UI).
const SCENES = [
  {
    name: "01-ready",
    scene: "ready",
    popupH: 230,
    en: {
      heading: 'Convert any PDF tab to <span class="accent">Markdown</span>',
      sub: "One click turns the PDF you are viewing into a clean .md file — text, headings, lists and tables included.",
      chips: ["One click", "Keeps tables", "CJK + Vietnamese"],
    },
    vi: {
      heading: 'Chuyển mọi tab PDF sang <span class="accent">Markdown</span>',
      sub: "Một cú nhấp biến PDF bạn đang xem thành file .md gọn gàng — gồm chữ, tiêu đề, danh sách và bảng.",
      chips: ["Một cú nhấp", "Giữ bảng biểu", "Đa ngôn ngữ"],
    },
  },
  {
    name: "02-local",
    scene: "converting",
    popupH: 250,
    en: {
      heading: 'Your files <span class="accent">never leave</span> your device',
      sub: "Every PDF is converted right inside your browser — no uploads, no servers, no account.",
      chips: ["Fully offline", "Private by design", "No account"],
    },
    vi: {
      heading: 'Tệp của bạn <span class="accent">không rời khỏi</span> thiết bị',
      sub: "Mọi PDF được chuyển đổi ngay trong trình duyệt — không upload, không server, không cần tài khoản.",
      chips: ["Hoàn toàn ngoại tuyến", "Riêng tư tuyệt đối", "Không cần tài khoản"],
    },
  },
  {
    name: "03-result",
    scene: "result",
    popupH: 430,
    en: {
      heading: 'Preview, <span class="accent">copy</span> or download',
      sub: "Bold, italics, links, headings and tables are preserved. Review the Markdown, then copy it or save the .md file.",
      chips: ["Bold · italic · links", "Markdown tables", "One-click copy"],
    },
    vi: {
      heading: 'Xem trước, <span class="accent">copy</span> hoặc tải về',
      sub: "Giữ in đậm, in nghiêng, liên kết, tiêu đề và bảng. Xem trước Markdown rồi copy hoặc lưu file .md.",
      chips: ["Đậm · nghiêng · liên kết", "Bảng Markdown", "Copy một chạm"],
    },
  },
  {
    name: "04-dark",
    scene: "result",
    scheme: "dark",
    popupH: 430,
    en: {
      heading: 'Looks great in <span class="accent">dark mode</span> too',
      sub: "The popup follows your system theme automatically — crisp and readable whether you work in light or dark.",
      chips: ["Auto theme", "WCAG contrast", "Keyboard friendly"],
    },
    vi: {
      heading: 'Đẹp cả ở <span class="accent">chế độ tối</span>',
      sub: "Giao diện tự đổi theo chủ đề hệ thống — rõ ràng, dễ đọc dù bạn dùng nền sáng hay tối.",
      chips: ["Tự đổi theme", "Tương phản tốt", "Thân thiện bàn phím"],
    },
  },
];

const PROMO = {
  en: {
    tile: "Convert any PDF tab to Markdown",
    marqTag: "Convert any PDF tab to Markdown — entirely inside your browser.",
    feats: [
      "100% local · no uploads",
      "Keeps tables, headings &amp; links",
      "Preview, copy or download .md",
    ],
  },
  vi: {
    tile: "Chuyển mọi tab PDF sang Markdown",
    marqTag: "Chuyển mọi tab PDF sang Markdown — hoàn toàn trong trình duyệt.",
    feats: [
      "100% cục bộ · không upload",
      "Giữ bảng, tiêu đề &amp; liên kết",
      "Xem trước, copy hoặc tải .md",
    ],
  },
};

await rm(OUT, { recursive: true, force: true });
await mkdir(TMP, { recursive: true });

for (const loc of ["en", "vi"]) {
  const sfx = loc === "en" ? "" : "-vi";
  for (const s of SCENES) {
    shoot(
      stage({ ...s[loc], scene: s.scene, scheme: s.scheme, popupH: s.popupH }),
      s.name + sfx,
      1280,
      800
    );
  }
  shoot(
    marquee({ tagline: PROMO[loc].marqTag, feats: PROMO[loc].feats }),
    `promo-marquee-1400x560${sfx}`,
    1400,
    560
  );
  shoot(tile({ tag: PROMO[loc].tile }), `promo-tile-440x280${sfx}`, 440, 280);
}

await rm(TMP, { recursive: true, force: true });
console.log("\nDone → store-assets/ (en + vi)");
