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

chrome.runtime.onInstalled.addListener(maybePrewarmOffscreen);
chrome.runtime.onStartup.addListener(maybePrewarmOffscreen);
maybePrewarmOffscreen();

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
