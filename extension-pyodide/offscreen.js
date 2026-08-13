import { IDLE_TEARDOWN_MS, getWorkerURL } from "./constants.js";

// The offscreen document exists only to host a Web Worker (extensions can't
// spawn workers from the service worker) and to bridge it to chrome.runtime.
// Pyodide runs in the worker so its synchronous convert() never blocks this
// main thread — the popup shares this renderer and would otherwise freeze, and
// get-status must stay answerable mid-conversion.
let worker = null;
let ready = false;
let converting = false;
let loadPhase = null; // i18n KEY of the current load stage; popup localizes it
// Completed outcome the popup hasn't consumed yet (popup was closed). A reopened
// popup picks it up via get-status; idle teardown flushes a result to a download.
let pendingResult = null;
let idleTimer = null;
// Latest {done, total} page heartbeat of the running conversion, so a popup
// reopened mid-run resumes the readout instead of showing a bare "Converting…".
let convertProgress = null;

function broadcast(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {});
}

function flushDownload(p) {
  if (!p || p.kind !== "result" || !p.markdown.trim()) return;
  const bytes = new TextEncoder().encode(p.markdown);
  const bin = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
  chrome.runtime.sendMessage({
    type: "download",
    url: `data:text/markdown;charset=utf-8;base64,${btoa(bin)}`,
    filename: p.filename,
  });
}

function scheduleIdleTeardown() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    flushDownload(pendingResult);
    pendingResult = null;
    chrome.runtime.sendMessage({ type: "close-offscreen" }).catch(() => {});
  }, IDLE_TEARDOWN_MS);
}

function cancelIdleTeardown() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

// Deliver a terminal outcome to the popup; if it's closed (no ack), buffer it so
// a reopened popup can pick it up, and re-arm the idle teardown.
async function deliver(message) {
  const popupHandled = await new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (resp) => {
      const ok = message.type === "result" ? resp?.ok : true;
      resolve(!chrome.runtime.lastError && ok);
    });
  });
  scheduleIdleTeardown();
  return popupHandled;
}

function handleWorkerMessage(msg) {
  switch (msg.type) {
    case "progress":
      loadPhase = msg.key;
      broadcast({ target: "popup", type: "progress", key: msg.key });
      break;
    case "ready":
      ready = true;
      loadPhase = null;
      broadcast({ target: "popup", type: "ready" });
      scheduleIdleTeardown();
      break;
    case "load-error":
      loadPhase = null;
      pendingResult = { kind: "error", key: msg.key };
      broadcast({ target: "popup", type: "error", key: msg.key });
      break;
    case "convert-progress":
      convertProgress = { done: msg.done, total: msg.total };
      broadcast({ target: "popup", type: "convert-progress", ...convertProgress });
      break;
    case "result": {
      converting = false;
      convertProgress = null;
      const payload = {
        markdown: msg.markdown,
        filename: msg.filename,
        pages: msg.pages,
        tables: msg.tables,
        warnings: msg.warnings,
        textChars: msg.textChars,
      };
      deliver({ target: "popup", type: "result", ...payload }).then((handled) => {
        pendingResult = handled ? null : { kind: "result", ...payload };
      });
      break;
    }
    case "convert-error":
      converting = false;
      convertProgress = null;
      deliver({ target: "popup", type: "error", key: msg.key }).then((handled) => {
        if (!handled) pendingResult = { kind: "error", key: msg.key };
      });
      break;
  }
}

function ensureWorker() {
  if (worker) return;
  worker = new Worker(getWorkerURL(), { type: "module" });
  worker.onmessage = (e) => handleWorkerMessage(e.data);
  worker.onerror = () => {
    if (ready) return; // a runtime error mid-convert surfaces via convert-error
    loadPhase = null;
    pendingResult = { kind: "error", key: "ofsErrStart" };
    broadcast({ target: "popup", type: "error", key: "ofsErrStart" });
  };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== "offscreen") return false;

  if (msg.type === "get-status") {
    sendResponse({
      ready,
      converting,
      pending: pendingResult,
      loadPhase,
      progress: convertProgress,
    });
    return false;
  }

  if (msg.type === "clear-pending") {
    pendingResult = null;
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "convert") {
    if (!ready) {
      broadcast({ target: "popup", type: "error", key: "ofsNotReady" });
      return false;
    }
    cancelIdleTeardown();
    pendingResult = null;
    convertProgress = null;
    converting = true;
    // Bytes travel via IndexedDB (popup → worker); only the filename comes over
    // chrome.runtime, so nothing here can hit the 64 MiB message cap.
    worker.postMessage({ type: "convert", filename: msg.filename });
    return false;
  }

  return false;
});

ensureWorker();
