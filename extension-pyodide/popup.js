import { STORAGE_KEY_HAS_USED } from "./constants.js";
import { buildToc, mdToHtml, mdToJson } from "./export.js";
import { idbPut, idbDelete, PDF_KEY } from "./idb.js";

const $ = (id) => document.getElementById(id);
const status = (msg) => ($("status").textContent = msg);
const t = (k, subs) => (chrome.i18n ? chrome.i18n.getMessage(k, subs) : k);
const errStatus = (m) => status(t("errorPrefix", [m]));
const PDF_RE = /\.pdf(?:[?#]|$)/i;

// Replace static UI text from _locales (data-i18n → textContent,
// data-i18n-aria → aria-label). Runs before any dynamic status updates.
function localizeStatic() {
  for (const el of document.querySelectorAll("[data-i18n]")) {
    const m = t(el.dataset.i18n);
    if (m) el.textContent = m;
  }
  for (const el of document.querySelectorAll("[data-i18n-aria]")) {
    const m = t(el.dataset.i18nAria);
    if (m) el.setAttribute("aria-label", m);
  }
}

let converting = false;
let popupReady = false;
let onPdfTab = false;
let convertWatchdog = null;
// Stall timeout, NOT a total budget: the worker heartbeats once per page, and
// every heartbeat re-arms this. A 798-page PDF legitimately runs for minutes,
// so capping total time killed big documents that were converting fine; what
// actually signals a hang is no page finishing for this long.
const CONVERT_STALL_MS = 120_000;

// Cancel support: the active download's AbortController, and whether we've
// handed the PDF to the offscreen runtime (convertPhase — Python is running and
// can only be stopped by tearing the offscreen document down). userCancelled
// suppresses the download error path when the abort was a deliberate cancel.
let activeController = null;
let convertPhase = false;
let userCancelled = false;

function showBar(on) {
  const bar = $("bar");
  if (bar) bar.hidden = !on;
}

function startProgress() {
  status(t("statusConverting"));
  showBar(true);
}

function showConvertProgress(done, total) {
  status(
    total > 1 ? t("statusConvertingPage", [String(done), String(total)]) : t("statusConverting")
  );
}

function stopProgress() {
  showBar(false);
}

function clearWatchdog() {
  if (convertWatchdog) {
    clearTimeout(convertWatchdog);
    convertWatchdog = null;
  }
}

// Kill the offscreen document (the only way to stop the synchronous Python
// run) and spin up a fresh one; the popup stays locked until "ready" arrives.
function restartOffscreen(message) {
  popupReady = false;
  chrome.runtime.sendMessage({ type: "close-offscreen" });
  chrome.runtime.sendMessage({ type: "ensure-offscreen" });
  const btn = $("convert");
  btn.disabled = true;
  btn.setAttribute("aria-disabled", "true");
  status(message);
  showBar(true);
  scheduleFirstTimeHint();
}

// Recovers the popup if conversion stalls. The stuck Python run keeps the
// offscreen runtime unusable, so restart it like a cancel — otherwise a stale
// result could land on an unlocked UI or a retry would queue behind it.
function startWatchdog(ms = CONVERT_STALL_MS) {
  clearWatchdog();
  convertWatchdog = setTimeout(() => {
    userCancelled = true;
    convertPhase = false;
    activeController = null;
    stopProgress();
    setConverting(false);
    restartOffscreen(t("errTooLong"));
  }, ms);
}

async function scheduleFirstTimeHint() {
  const stored = await chrome.storage.local.get(STORAGE_KEY_HAS_USED).catch(() => ({}));
  const isFirstTime = !stored[STORAGE_KEY_HAS_USED];
  setTimeout(() => {
    if (!popupReady) {
      const el = $("hint");
      if (el) el.textContent = t(isFirstTime ? "hintFirstUse" : "hintReloading");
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
  const cancel = $("cancel");
  if (cancel) cancel.hidden = !active;
}

function enableConvert() {
  showBar(false);
  status(t("statusReady"));
  const btn = $("convert");
  btn.disabled = false;
  btn.setAttribute("aria-disabled", "false");
  btn.focus();
}

// Abort an in-flight conversion. During download we just abort the fetch.
// Once the PDF is in the offscreen runtime (convertPhase), the synchronous
// Python cannot be interrupted — the only reliable stop is to close the
// offscreen document (killing the WASM execution) and spin up a fresh one.
function cancelConversion() {
  if (!converting) return;
  userCancelled = true;
  clearWatchdog();
  if (activeController) {
    try {
      activeController.abort();
    } catch (_) {}
  }
  const wasConverting = convertPhase;
  convertPhase = false;
  activeController = null;
  stopProgress();
  setConverting(false);
  if (wasConverting) {
    // Drop the staged PDF in case the worker was torn down before reading it.
    idbDelete(PDF_KEY).catch(() => {});
    restartOffscreen(t("statusCancelledReloading"));
  } else {
    status(t("statusCancelled"));
  }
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
  } catch {
    return null;
  }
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
  } catch {
    return null;
  }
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
  } catch {
    return null;
  }
}

function tryContentDisposition(header) {
  if (!header) return null;
  let m = header.match(/filename\*\s*=\s*[^']*'[^']*'([^;]+)/i);
  if (m) {
    try {
      return cleanStem(decodeURIComponent(m[1].trim().replace(/^"|"$/g, "")));
    } catch {
      return cleanStem(m[1].trim().replace(/^"|"$/g, ""));
    }
  }
  m = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  return m ? cleanStem(m[1]) : null;
}

const fallbackStem = () =>
  `${t("filenameFallback") || "document"}-${new Date().toISOString().slice(0, 10)}`;

function domainBasedFallback(url) {
  let domain = "";
  try {
    if (url && url.startsWith("blob:")) domain = new URL(url.slice(5)).hostname;
    else if (url) domain = new URL(url).hostname;
  } catch {}
  domain = (domain || "").replace(/^www\./, "").replace(/[^\w.-]/g, "");
  return domain ? `${domain}-${new Date().toISOString().slice(0, 10)}` : fallbackStem();
}

function ensureValidStem(stem) {
  let s = (stem || "").trim().replace(/^[\s.-]+|[\s.-]+$/g, "");
  if (!s || /^[^a-zA-Z0-9À-￿]/.test(s)) return fallbackStem();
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
  } catch {
    return false;
  }
}

// ===== Result handler =====
let displayStem = null;
let currentTabId = null;
let resultMarkdown = null;
let resultFilename = null;
let resultPages = null;
let lastBlobUrl = null;

const stemOf = (name) => (name || "document").replace(/\.[^./\\]*$/, "");

// Build the chosen export format from the converter's Markdown. Pure transforms
// from export.js — no Pyodide round-trip.
function buildOutput() {
  const fmt = $("format")?.value || "md";
  const withToc = !!$("toc")?.checked;
  const md = resultMarkdown || "";
  const stem = stemOf(resultFilename);
  if (fmt === "json") {
    const json = mdToJson(md, { source: `${stem}.pdf`, pages: resultPages });
    return { text: JSON.stringify(json, null, 2), ext: "json", mime: "application/json" };
  }
  if (fmt === "html") {
    const body = withToc ? `${buildToc(md, { heading: t("tocHeading") })}\n\n${md}` : md;
    return { text: mdToHtml(body, { title: stem }), ext: "html", mime: "text/html" };
  }
  const toc = withToc ? buildToc(md, { heading: t("tocHeading") }) : "";
  return { text: toc ? `${toc}\n\n${md}` : md, ext: "md", mime: "text/markdown" };
}

function updatePreview() {
  const preview = $("preview");
  if (!preview || !resultMarkdown) return;
  preview.textContent = buildOutput().text.split("\n").slice(0, 20).join("\n");
}

function handleResult({ markdown, filename, pages, tables, warnings, textChars }, sendResponse) {
  clearWatchdog();
  convertPhase = false;
  activeController = null;
  stopProgress();
  chrome.storage.local.set({ [STORAGE_KEY_HAS_USED]: true }).catch(() => {});
  // No extractable text → scanned / image-only PDF. Warn instead of presenting
  // an empty result as success; keep the Convert button for a retry.
  if (textChars === 0) {
    status(t("errScanned"));
    setConverting(false);
    sendResponse({ ok: true });
    return;
  }
  resultMarkdown = markdown;
  resultFilename = filename;
  resultPages = pages;
  const warn = warnings ? t("statusWarnSuffix", [String(warnings)]) : "";
  status(t("statusDone", [String(pages), String(tables), markdown.length.toLocaleString(), warn]));
  $("convert").hidden = true;
  $("result").hidden = false;
  updatePreview();
  if (currentTabId) {
    chrome.storage.session.remove(`stem_${currentTabId}`).catch(() => {});
    // Persist per-tab so the result survives closing the popup — reopening
    // re-shows it (Download/Copy stay usable) instead of resetting to Ready.
    chrome.storage.session
      .set({
        [`result_${currentTabId}`]: { markdown, filename, pages, tables, warnings, textChars },
      })
      .catch(() => {});
  }
  setConverting(false);
  sendResponse({ ok: true });
}

function downloadResult() {
  if (!resultMarkdown) return;
  const { text, ext, mime } = buildOutput();
  if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  lastBlobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = lastBlobUrl;
  a.download = `${stemOf(resultFilename)}.${ext}`;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the download a moment to claim the URL before revoking; the unload
  // handler covers the popup closing first.
  setTimeout(() => {
    if (lastBlobUrl) {
      URL.revokeObjectURL(lastBlobUrl);
      lastBlobUrl = null;
    }
  }, 5000);
}

async function copyResult(btn) {
  if (!resultMarkdown) return;
  try {
    await navigator.clipboard.writeText(buildOutput().text);
    const prev = btn.textContent;
    btn.textContent = t("copyDone");
    setTimeout(() => {
      btn.textContent = prev;
    }, 1500);
  } catch {
    status(t("errCopyFailed"));
  }
}

window.addEventListener("unload", () => {
  if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
});

// ===== Messaging =====
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== "popup") return false;
  switch (msg.type) {
    case "progress":
      // Offscreen sends an i18n key (it can't localize itself); popup resolves it.
      status(t(msg.key));
      break;
    case "convert-progress":
      if (!convertPhase || userCancelled) break;
      showConvertProgress(msg.done, msg.total);
      startWatchdog(); // a finished page proves the run is alive
      break;
    case "ready":
      popupReady = true;
      clearHint();
      if (!onPdfTab) break;
      enableConvert();
      break;
    case "result":
      if (userCancelled) {
        sendResponse({ ok: true });
        return true;
      }
      handleResult(msg, sendResponse);
      return true;
    case "error":
      if (userCancelled) {
        sendResponse({ ok: true }); // stray error from a cancelled run
        return true;
      }
      clearWatchdog();
      convertPhase = false;
      activeController = null;
      stopProgress();
      errStatus(t(msg.key));
      if (converting) setConverting(false);
      sendResponse({ ok: true });
      return true;
  }
  return false;
});

// ===== Filename cache (per tab, session-scoped) =====
async function loadCachedStem(tabId) {
  try {
    const data = await chrome.storage.session.get(`stem_${tabId}`);
    return data[`stem_${tabId}`] || null;
  } catch {
    return null;
  }
}

async function saveCachedStem(tabId, stem) {
  try {
    await chrome.storage.session.set({ [`stem_${tabId}`]: stem });
  } catch {}
}

// ===== Main =====
async function init() {
  localizeStatic();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || tab?.pendingUrl || "";
  currentTabId = tab?.id || null;

  displayStem = (await loadCachedStem(currentTabId)) || (await detectFilename(tab));
  if (displayStem) saveCachedStem(currentTabId, displayStem);
  $("filename").textContent = displayStem ? `${displayStem}.pdf` : t("filenamePending");

  if (!url) {
    status(t("errNoTabAccess"));
    return;
  }

  const isPdf = await detectIsPdf(url);
  if (!isPdf) {
    status(t("errNotPdf"));
    return;
  }
  onPdfTab = true;

  chrome.runtime.sendMessage({ type: "ensure-offscreen" });

  $("convert").addEventListener("click", async () => {
    setConverting(true);
    userCancelled = false;
    convertPhase = false;
    // Starting fresh — drop any persisted result for this tab.
    if (currentTabId) chrome.storage.session.remove(`result_${currentTabId}`).catch(() => {});
    const controller = new AbortController();
    activeController = controller;
    const fetchTimeout = setTimeout(() => controller.abort(), 120_000);
    try {
      status(t("statusDownloading", ["0"]));
      let resp;
      try {
        resp = await fetch(url, { signal: controller.signal });
      } catch (e) {
        clearTimeout(fetchTimeout);
        if (userCancelled) return;
        stopProgress();
        let msg;
        if (e.name === "AbortError") {
          msg = t("errDownloadTimeout");
        } else if (url.startsWith("file://")) {
          msg = t("errFileAccess");
        } else {
          msg = t("errNetwork");
        }
        errStatus(msg);
        setConverting(false);
        return;
      }
      clearTimeout(fetchTimeout);

      if (!resp.ok) {
        const hints = {
          401: t("err401"),
          403: t("err403"),
          404: t("err404"),
          429: t("err429"),
        };
        throw new Error(hints[resp.status] || t("errHttpStatus", [String(resp.status)]));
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
          status(
            t("statusDownloading", [
              String(Math.min(99, Math.round((received / contentLength) * 100))),
            ])
          );
        } else {
          status(t("statusDownloadingMb", [(received / 1024 / 1024).toFixed(1)]));
        }
      }

      const bytes = new Uint8Array(received);
      let pos = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, pos);
        pos += chunk.length;
      }

      startProgress();
      startWatchdog();
      activeController = null;
      convertPhase = true;
      // Hand the raw bytes to the worker via IndexedDB instead of a base64
      // chrome.runtime message — the latter caps at 64 MiB (~48 MB PDF).
      try {
        await idbPut(PDF_KEY, bytes);
      } catch (_) {
        clearWatchdog();
        convertPhase = false;
        stopProgress();
        errStatus(t("errStoreFailed"));
        setConverting(false);
        return;
      }
      chrome.runtime.sendMessage({
        target: "offscreen",
        type: "convert",
        filename: `${ensureValidStem(displayStem)}.md`,
      });
    } catch (e) {
      if (userCancelled) return;
      stopProgress();
      errStatus(e.message);
      setConverting(false);
    }
  });

  $("cancel").addEventListener("click", cancelConversion);

  $("download").addEventListener("click", downloadResult);
  $("copy").addEventListener("click", (e) => copyResult(e.currentTarget));
  $("format").addEventListener("change", updatePreview);
  $("toc").addEventListener("change", updatePreview);

  // A completed conversion for this tab persists across popup close — re-show it
  // so Download/Copy stay available (cleared when a new conversion starts).
  const savedKey = `result_${currentTabId}`;
  const saved = (await chrome.storage.session.get(savedKey).catch(() => ({})))[savedKey];
  if (saved?.markdown) {
    popupReady = true;
    clearHint();
    handleResult(saved, () => {});
    return;
  }

  // Re-sync with a conversion from a previous popup session. Pyodide runs in a
  // worker, so the offscreen main thread answers get-status live even mid-run —
  // no storage flag needed.
  try {
    const resp = await chrome.runtime.sendMessage({ target: "offscreen", type: "get-status" });
    if (resultMarkdown) {
      // A live "result" message already rendered during this reopen — keep it,
      // don't let get-status clobber the UI back to "Ready".
      popupReady = true;
      clearHint();
    } else if (resp?.converting) {
      // Still converting in the worker — restore the UI and wait for the result.
      popupReady = true;
      userCancelled = false;
      convertPhase = true;
      clearHint();
      setConverting(true);
      startProgress();
      if (resp.progress) showConvertProgress(resp.progress.done, resp.progress.total);
      startWatchdog();
    } else if (resp?.pending) {
      // Conversion finished while the popup was closed — show its buffered
      // result/error instead of a stale "Ready", then release the buffer.
      popupReady = true;
      clearHint();
      if (resp.pending.kind === "result") handleResult(resp.pending, () => {});
      else errStatus(t(resp.pending.key));
      chrome.runtime.sendMessage({ target: "offscreen", type: "clear-pending" });
    } else if (resp?.ready) {
      popupReady = true;
      clearHint();
      enableConvert();
    } else {
      // Show the real load stage if the offscreen is mid-load; the generic
      // "Loading…" looks frozen during the long WASM/library steps.
      status(resp?.loadPhase ? t(resp.loadPhase) : t("statusLoading"));
      showBar(true);
      scheduleFirstTimeHint();
    }
  } catch {
    status(t("statusLoading"));
    showBar(true);
    scheduleFirstTimeHint();
  }
}

init().catch(() => {});
