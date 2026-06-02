import { STORAGE_KEY_HAS_USED } from "./constants.js";

const $ = (id) => document.getElementById(id);
const status = (msg) => ($("status").textContent = msg);
const PDF_RE = /\.pdf(?:[?#]|$)/i;

let converting = false;
let popupReady = false;
let onPdfTab = false;
let convertWatchdog = null;
const CONVERT_TIMEOUT_MS = 90_000;

function showBar(on) {
  const bar = $("bar");
  if (bar) bar.hidden = !on;
}

function startProgress() {
  status("Converting…");
  showBar(true);
}

function stopProgress() {
  showBar(false);
}

function clearWatchdog() {
  if (convertWatchdog) { clearTimeout(convertWatchdog); convertWatchdog = null; }
}

// Frees the popup UI if conversion never returns. The Python work runs
// synchronously in the offscreen document and cannot be aborted from here —
// this only re-enables the UI so the user isn't stuck forever.
function startWatchdog() {
  clearWatchdog();
  convertWatchdog = setTimeout(() => {
    stopProgress();
    status("Conversion is taking too long — try a smaller PDF, then reload.");
    setConverting(false);
  }, CONVERT_TIMEOUT_MS);
}

async function scheduleFirstTimeHint() {
  const stored = await chrome.storage.local.get(STORAGE_KEY_HAS_USED).catch(() => ({}));
  const isFirstTime = !stored[STORAGE_KEY_HAS_USED];
  setTimeout(() => {
    if (!popupReady) {
      const el = $("hint");
      if (el) el.textContent = isFirstTime
        ? "Loading PDF converter (first use only, ~5s)…"
        : "Reloading PDF converter (~5s)…";
    }
  }, 3000);
}

function clearHint() {
  const el = $("hint");
  if (el) el.textContent = "";
}

function setConverting(active) {
  converting = active;
  const btn = $("convert");
  btn.disabled = active;
  btn.setAttribute("aria-disabled", String(active));
  if (active) btn.setAttribute("aria-busy", "true");
  else btn.removeAttribute("aria-busy");
}

function enableConvert() {
  showBar(false);
  status("Ready.");
  const btn = $("convert");
  btn.disabled = false;
  btn.setAttribute("aria-disabled", "false");
  btn.focus();
}

// ===== Filename detection =====
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const isUuidLike = (s) => !s || UUID_RE.test(s);

const sanitizeStem = (s) =>
  (s || "")
    .replace(/[/\\:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim();

const cleanStem = (name) => {
  const stem = sanitizeStem(name).replace(/\.pdf$/i, "");
  return stem && !isUuidLike(stem) ? stem : null;
};

function tryUrlPath(url) {
  if (!url || url.startsWith("blob:")) return null;
  try {
    const u = new URL(url);
    const last = decodeURIComponent(u.pathname.split("/").pop() || "");
    return cleanStem(last);
  } catch { return null; }
}

function tryUrlParams(url) {
  if (!url) return null;
  try {
    const params = new URL(url).searchParams;
    for (const key of ["file", "filename", "name", "download", "doc", "pdf"]) {
      const v = params.get(key);
      if (!v) continue;
      const s = cleanStem(decodeURIComponent(v));
      if (s) return s;
    }
    return null;
  } catch { return null; }
}

function tryTabTitle(title) {
  if (!title) return null;
  let t = title.trim();
  t = t.replace(/\s*[-–—]\s*(Google Chrome|Mozilla Firefox|Brave|Edge|Safari)\s*$/i, "");
  t = t.replace(/\s*[-–—|]\s*(Google Drive|Dropbox|OneDrive|Notion|Box|GitHub)\s*$/i, "");
  t = t.replace(/^\s*(?:PDF Viewer|PDF|Loading)\s*[-–—:]\s*/i, "");
  t = t.replace(/^[\p{Emoji}\p{So}\p{Sk}]+\s*/u, "");
  t = t.replace(/^https?:\/\/[^/]+\//, "");
  return cleanStem(t);
}

async function tryOpenerTab(openerTabId) {
  if (!openerTabId) return null;
  try {
    const opener = await chrome.tabs.get(openerTabId);
    return tryTabTitle(opener.title);
  } catch { return null; }
}

function tryContentDisposition(header) {
  if (!header) return null;
  let m = header.match(/filename\*\s*=\s*[^']*'[^']*'([^;]+)/i);
  if (m) {
    try { return cleanStem(decodeURIComponent(m[1].trim().replace(/^"|"$/g, ""))); }
    catch { return cleanStem(m[1].trim().replace(/^"|"$/g, "")); }
  }
  m = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  return m ? cleanStem(m[1]) : null;
}

function domainBasedFallback(url) {
  let domain = "";
  try {
    if (url && url.startsWith("blob:")) domain = new URL(url.slice(5)).hostname;
    else if (url) domain = new URL(url).hostname;
  } catch {}
  domain = (domain || "").replace(/^www\./, "").replace(/[^\w.-]/g, "");
  if (!domain) domain = "document";
  return `${domain}-${new Date().toISOString().slice(0, 10)}`;
}

function ensureValidStem(stem) {
  let s = (stem || "").trim().replace(/^[\s.-]+|[\s.-]+$/g, "");
  if (!s || /^[^a-zA-Z0-9À-￿]/.test(s)) return `document-${new Date().toISOString().slice(0, 10)}`;
  return s;
}

async function detectFilename(tab) {
  const strategies = [
    () => tryUrlPath(tab?.url),
    () => tryUrlParams(tab?.url),
    () => tryTabTitle(tab?.title),
    async () => await tryOpenerTab(tab?.openerTabId),
  ];
  for (const fn of strategies) {
    const result = await fn();
    if (result) return result;
  }
  return null;
}

// ===== PDF detection =====
async function detectIsPdf(url) {
  if (!url || url.startsWith("chrome://") || url.startsWith("chrome-extension://")) return false;
  if (url.startsWith("file://")) return true;
  if (PDF_RE.test(url) || url.startsWith("blob:")) return true;
  try {
    const r = await fetch(url, { method: "HEAD" });
    return (r.headers.get("content-type") || "").toLowerCase().includes("pdf");
  } catch { return false; }
}

// ===== Result handler =====
let displayStem = null;
let currentTabId = null;
let resultMarkdown = null;
let resultFilename = null;
let lastBlobUrl = null;

function handleResult({ markdown, filename, pages, tables, warnings }, sendResponse) {
  clearWatchdog();
  resultMarkdown = markdown;
  resultFilename = filename;
  stopProgress();
  const warn = warnings ? ` · ${warnings} section${warnings > 1 ? "s" : ""} may be incomplete` : "";
  status(`Done — ${pages} pages, ${tables} tables, ${markdown.length.toLocaleString()} chars${warn}.`);
  const preview = $("preview");
  if (preview) preview.textContent = markdown.split("\n").slice(0, 20).join("\n");
  $("convert").hidden = true;
  $("result").hidden = false;
  if (currentTabId) chrome.storage.session.remove(`stem_${currentTabId}`).catch(() => {});
  chrome.storage.local.set({ [STORAGE_KEY_HAS_USED]: true }).catch(() => {});
  setConverting(false);
  sendResponse({ ok: true });
}

function downloadResult() {
  if (!resultMarkdown) return;
  if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
  const blob = new Blob([resultMarkdown], { type: "text/markdown;charset=utf-8" });
  lastBlobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = lastBlobUrl;
  a.download = resultFilename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { if (lastBlobUrl) { URL.revokeObjectURL(lastBlobUrl); lastBlobUrl = null; } }, 0);
}

async function copyResult(btn) {
  if (!resultMarkdown) return;
  try {
    await navigator.clipboard.writeText(resultMarkdown);
    const prev = btn.textContent;
    btn.textContent = "Copied!";
    setTimeout(() => { btn.textContent = prev; }, 1500);
  } catch {
    status("Copy failed — select the preview text and copy manually.");
  }
}

window.addEventListener("unload", () => { if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl); });

// ===== Messaging =====
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== "popup") return false;
  switch (msg.type) {
    case "progress": status(msg.message); break;
    case "ready":
      popupReady = true;
      clearHint();
      if (!onPdfTab) break;
      enableConvert();
      break;
    case "result":
      handleResult(msg, sendResponse);
      return true;
    case "error":
      clearWatchdog();
      stopProgress();
      status(`Error: ${msg.message}`);
      if (converting) setConverting(false);
      break;
  }
  return false;
});

// ===== Filename cache (per tab, session-scoped) =====
async function loadCachedStem(tabId) {
  try {
    const data = await chrome.storage.session.get(`stem_${tabId}`);
    return data[`stem_${tabId}`] || null;
  } catch { return null; }
}

async function saveCachedStem(tabId, stem) {
  try { await chrome.storage.session.set({ [`stem_${tabId}`]: stem }); } catch {}
}

// ===== Main =====
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || tab?.pendingUrl || "";
  currentTabId = tab?.id || null;

  displayStem = await loadCachedStem(currentTabId) || await detectFilename(tab);
  if (displayStem) saveCachedStem(currentTabId, displayStem);
  $("filename").textContent = displayStem
    ? `${displayStem}.pdf`
    : "(auto-detected after fetch)";

  if (!url) {
    status('No access to this tab. If opening a local PDF, enable "Allow access to file URLs": chrome://extensions → PDF to MD → Details.');
    return;
  }

  const isPdf = await detectIsPdf(url);
  if (!isPdf) {
    status("Current tab is not a PDF.");
    return;
  }
  onPdfTab = true;

  chrome.runtime.sendMessage({ type: "ensure-offscreen" });

  try {
    const resp = await chrome.runtime.sendMessage({ target: "offscreen", type: "get-status" });
    if (resp?.ready) {
      popupReady = true;
      clearHint();
      enableConvert();
    } else {
      status("Loading…");
      showBar(true);
      scheduleFirstTimeHint();
    }
  } catch {
    status("Loading…");
    showBar(true);
    scheduleFirstTimeHint();
  }

  $("convert").addEventListener("click", async () => {
    setConverting(true);
    const controller = new AbortController();
    const fetchTimeout = setTimeout(() => controller.abort(), 120_000);
    try {
      status("Downloading PDF… 0%");
      let resp;
      try {
        resp = await fetch(url, { signal: controller.signal });
      } catch (e) {
        clearTimeout(fetchTimeout);
        stopProgress();
        let msg;
        if (e.name === "AbortError") {
          msg = "Download timed out — PDF may be too large or your connection too slow.";
        } else if (url.startsWith("file://")) {
          msg = 'Enable "Allow access to file URLs": chrome://extensions → PDF to MD → Details.';
        } else {
          msg = "Network error — check your connection and try again.";
        }
        status(`Error: ${msg}`);
        setConverting(false);
        return;
      }
      clearTimeout(fetchTimeout);

      if (!resp.ok) {
        const hints = {
          401: "This PDF requires login — open it in the tab first, then retry.",
          403: "Access denied — the server does not allow downloading this PDF.",
          404: "PDF not found — the link may be broken.",
          429: "Too many requests — please wait a moment and try again.",
        };
        throw new Error(hints[resp.status] || `Server returned HTTP ${resp.status}.`);
      }

      if (!displayStem) {
        const fromCd = tryContentDisposition(resp.headers.get("content-disposition"));
        displayStem = fromCd || domainBasedFallback(url);
        $("filename").textContent = `${displayStem}.pdf`;
        saveCachedStem(currentTabId, displayStem);
      }

      const contentLength = parseInt(resp.headers.get("content-length") || "0");
      const reader = resp.body.getReader();
      const chunks = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.length;
        if (contentLength > 0) {
          status(`Downloading PDF… ${Math.min(99, Math.round(received / contentLength * 100))}%`);
        } else {
          status(`Downloading PDF… ${(received / 1024 / 1024).toFixed(1)} MB`);
        }
      }

      const bytes = new Uint8Array(received);
      let pos = 0;
      for (const chunk of chunks) { bytes.set(chunk, pos); pos += chunk.length; }

      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
      }
      startProgress();
      startWatchdog();
      chrome.runtime.sendMessage({
        target: "offscreen",
        type: "convert",
        pdfBase64: btoa(binary),
        filename: `${ensureValidStem(displayStem)}.md`,
      });
    } catch (e) {
      stopProgress();
      status(`Error: ${e.message}`);
      setConverting(false);
    }
  });

  $("download").addEventListener("click", downloadResult);
  $("copy").addEventListener("click", (e) => copyResult(e.currentTarget));
}

init();
