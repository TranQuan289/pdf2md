import { STORAGE_KEY_HAS_USED, getOffscreenURL } from "./constants.js";

let _ensuring = null;

// Serialize concurrent callers (popup "ensure-offscreen" + startup prewarm) so
// two check-then-create races can't both call createDocument — the second would
// throw "Only a single offscreen document may be created".
async function ensureOffscreen() {
  if (_ensuring) return _ensuring;
  _ensuring = (async () => {
    if (await chrome.offscreen.hasDocument()) return;
    try {
      await chrome.offscreen.createDocument({
        url: getOffscreenURL(),
        reasons: ["WORKERS"],
        justification: "Run Pyodide Python runtime for PDF conversion",
      });
    } catch (e) {
      if (!/single offscreen document/i.test(String(e?.message || e))) throw e;
    }
  })().finally(() => {
    _ensuring = null;
  });
  return _ensuring;
}

async function maybePrewarmOffscreen() {
  const stored = await chrome.storage.local.get(STORAGE_KEY_HAS_USED);
  if (stored[STORAGE_KEY_HAS_USED]) {
    await ensureOffscreen();
  }
}

// Prewarm eagerly on install/update — installing a PDF converter implies intent
// to use it, so pay the heavy WASM/library load in the background now instead of
// at the user's first click. onStartup/SW-boot stay gated on prior use.
chrome.runtime.onInstalled.addListener(() => ensureOffscreen());
chrome.runtime.onStartup.addListener(maybePrewarmOffscreen);
maybePrewarmOffscreen();

// Prewarm when the user lands on a PDF tab, before they click the toolbar icon,
// so the runtime is (often) ready by the time the popup opens. Cheap URL match
// only — no HEAD fetch; ensureOffscreen is idempotent. url is present thanks to
// the <all_urls> host permission (no "tabs" permission needed).
const PDF_URL_RE = /\.pdf(?:[?#]|$)/i;
chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  const url = changeInfo.url || (changeInfo.status === "complete" ? tab.url : "");
  if (url && PDF_URL_RE.test(url)) ensureOffscreen();
});

let _nextFilename = null;
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  if (_nextFilename) {
    suggest({ filename: _nextFilename, conflictAction: "uniquify" });
    _nextFilename = null;
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "ensure-offscreen") ensureOffscreen();
  if (msg.type === "close-offscreen") {
    chrome.offscreen.closeDocument().catch(() => {});
  }
  if (msg.type === "download") {
    _nextFilename = msg.filename;
    chrome.downloads.download({ url: msg.url, filename: msg.filename, saveAs: false });
  }
});
