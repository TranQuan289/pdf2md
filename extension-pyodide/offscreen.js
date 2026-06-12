import { loadPyodide } from "./lib/pyodide/pyodide.mjs";
import {
  PYODIDE_PACKAGES,
  CUSTOM_WHEELS,
  WHEELS_EMFS_DIR,
  IDLE_TEARDOWN_MS,
  getURLBase,
  getPyodideIndexURL,
  getConverterURL,
} from "./constants.js";

let pyodide = null;
let ready = false;
let idleTimer = null;

const t = (k) => chrome.i18n.getMessage(k);

function broadcast(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {});
}

function scheduleIdleTeardown() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    chrome.runtime.sendMessage({ type: "close-offscreen" }).catch(() => {});
  }, IDLE_TEARDOWN_MS);
}

// A conversion is active work — the idle timer must not fire mid-run and
// close the document before the result is delivered.
function cancelIdleTeardown() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

async function init() {
  const t0 = performance.now();
  try {
    broadcast({ target: "popup", type: "progress", message: t("ofsLoadingRuntime") });
    pyodide = await loadPyodide({
      indexURL: getPyodideIndexURL(),
      fullStdLib: false,
    });

    broadcast({ target: "popup", type: "progress", message: t("ofsLoadingLibs") });
    await pyodide.loadPackage(PYODIDE_PACKAGES);

    broadcast({ target: "popup", type: "progress", message: t("ofsInstalling") });
    try {
      pyodide.FS.mkdirTree(WHEELS_EMFS_DIR);
    } catch (_) {}
    const emfsPaths = [];
    for (const w of CUSTOM_WHEELS) {
      const fname = w.split("/").pop();
      const buf = await fetch(getURLBase() + w).then((r) => r.arrayBuffer());
      pyodide.FS.writeFile(`${WHEELS_EMFS_DIR}/${fname}`, new Uint8Array(buf));
      emfsPaths.push(`emfs:${WHEELS_EMFS_DIR}/${fname}`);
    }
    pyodide.globals.set("_wheels", emfsPaths);
    await pyodide.runPythonAsync(`
import micropip
await micropip.install(list(_wheels), deps=False)
`);

    broadcast({ target: "popup", type: "progress", message: t("ofsAlmostReady") });
    const code = await fetch(getConverterURL()).then((r) => r.text());
    pyodide.runPython(code);

    ready = true;
    broadcast({ target: "popup", type: "ready" });
    console.log(`[pyodide] loaded: ${(performance.now() - t0).toFixed(0)}ms`);
    scheduleIdleTeardown();
  } catch (e) {
    const msg = String(e?.message || e || "");
    let hint;
    if (/memory|oom/i.test(msg)) {
      hint = t("ofsErrMemory");
    } else if (/wasm/i.test(msg)) {
      hint = t("ofsErrWasm");
    } else if (/fetch|load|network/i.test(msg)) {
      hint = t("ofsErrLoad");
    } else {
      hint = t("ofsErrStart");
    }
    broadcast({ target: "popup", type: "error", message: hint });
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== "offscreen") return false;

  if (msg.type === "get-status") {
    sendResponse({ ready });
    return false;
  }

  if (msg.type === "convert") {
    if (!ready) {
      broadcast({ target: "popup", type: "error", message: t("ofsNotReady") });
      return false;
    }
    cancelIdleTeardown();
    (async () => {
      let data;
      try {
        data = Uint8Array.from(atob(msg.pdfBase64), (c) => c.charCodeAt(0));
      } catch (_) {
        broadcast({ target: "popup", type: "error", message: t("ofsTransferErr") });
        scheduleIdleTeardown();
        return;
      }
      try {
        pyodide.globals.set("_pdf_bytes", data);
        let result;
        try {
          result = pyodide
            .runPython("convert(bytes(_pdf_bytes))")
            .toJs({ dict_converter: Object.fromEntries });
        } finally {
          pyodide.globals.delete("_pdf_bytes");
        }

        const popupHandled = await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            {
              target: "popup",
              type: "result",
              markdown: result.markdown,
              filename: msg.filename,
              pages: result.pages,
              tables: result.tables,
              warnings: result.warnings,
              textChars: result.text_chars,
            },
            (resp) => resolve(!chrome.runtime.lastError && resp?.ok)
          );
        });

        if (!popupHandled && result.markdown.trim()) {
          const bytes = new TextEncoder().encode(result.markdown);
          const bin = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
          chrome.runtime.sendMessage({
            type: "download",
            url: `data:text/markdown;charset=utf-8;base64,${btoa(bin)}`,
            filename: msg.filename,
          });
        }

        scheduleIdleTeardown();
      } catch (e) {
        const raw = String(e?.message || e || "");
        let errMsg;
        if (/PDFEncryption|password/i.test(raw)) {
          errMsg = t("ofsErrEncrypted");
        } else if (/PdfReadError|PDFSyntax|PdfStreamError|invalid pdf/i.test(raw)) {
          errMsg = t("ofsErrCorrupted");
        } else if (/MemoryError|oom/i.test(raw)) {
          errMsg = t("ofsErrOom");
        } else if (/TypeError|AttributeError|KeyError/i.test(raw)) {
          errMsg = t("ofsErrUnsupported");
        } else {
          errMsg = t("ofsErrGeneric");
        }
        broadcast({ target: "popup", type: "error", message: errMsg });
        scheduleIdleTeardown();
      }
    })();
    return false;
  }

  return false;
});

init();
