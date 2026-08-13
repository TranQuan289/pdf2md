// Pyodide runs here — on a dedicated worker thread — so the long, SYNCHRONOUS
// convert() call never blocks the offscreen document's main thread (which shares
// a renderer process with the popup and would otherwise freeze it).
//
// Workers have no chrome.* APIs: no i18n (send message KEYS, popup localizes),
// no storage, no runtime.getURL (build URLs from self.location). Only the data
// constants are imported from constants.js — its getURL helpers are never called.
import { loadPyodide } from "./lib/pyodide/pyodide.mjs";
import { PYODIDE_PACKAGES, CUSTOM_WHEELS, WHEELS_EMFS_DIR } from "./constants.js";
import { idbGet, idbDelete, PDF_KEY } from "./idb.js";

let pyodide = null;
let ready = false;
const base = new URL("./", self.location.href).href;

const post = (msg) => self.postMessage(msg);

async function init() {
  try {
    post({ type: "progress", key: "ofsLoadingRuntime" });
    pyodide = await loadPyodide({ indexURL: `${base}lib/pyodide/`, fullStdLib: false });

    post({ type: "progress", key: "ofsLoadingLibs" });
    await pyodide.loadPackage(PYODIDE_PACKAGES);

    post({ type: "progress", key: "ofsInstalling" });
    try {
      pyodide.FS.mkdirTree(WHEELS_EMFS_DIR);
    } catch (_) {}
    const emfsPaths = [];
    for (const w of CUSTOM_WHEELS) {
      const fname = w.split("/").pop();
      const buf = await fetch(base + w).then((r) => r.arrayBuffer());
      pyodide.FS.writeFile(`${WHEELS_EMFS_DIR}/${fname}`, new Uint8Array(buf));
      emfsPaths.push(`emfs:${WHEELS_EMFS_DIR}/${fname}`);
    }
    pyodide.globals.set("_wheels", emfsPaths);
    await pyodide.runPythonAsync(`
import micropip
await micropip.install(list(_wheels), deps=False)
`);

    post({ type: "progress", key: "ofsAlmostReady" });
    const code = await fetch(`${base}python/converter.py`).then((r) => r.text());
    pyodide.runPython(code);

    ready = true;
    post({ type: "ready" });
  } catch (e) {
    const msg = String(e?.message || e || "");
    let key;
    if (/memory|oom/i.test(msg)) {
      key = "ofsErrMemory";
    } else if (/wasm/i.test(msg)) {
      key = "ofsErrWasm";
    } else if (/fetch|load|network/i.test(msg)) {
      key = "ofsErrLoad";
    } else {
      key = "ofsErrStart";
    }
    post({ type: "load-error", key });
  }
}

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type !== "convert") return;
  if (!ready) {
    post({ type: "convert-error", key: "ofsNotReady" });
    return;
  }
  // The popup staged the PDF bytes in IndexedDB (no 64 MiB message cap). Read
  // and remove them; the async read runs on the worker thread and doesn't block
  // the offscreen main thread.
  let data;
  try {
    data = await idbGet(PDF_KEY);
    await idbDelete(PDF_KEY);
  } catch (_) {
    data = null;
  }
  if (!data) {
    post({ type: "convert-error", key: "ofsTransferErr" });
    return;
  }
  try {
    pyodide.globals.set("_pdf_bytes", data);
    // Heartbeat: convert() calls this once per page. The popup shows it as
    // progress and resets its stall watchdog on it — without a heartbeat a
    // legitimately long document is indistinguishable from a hang, and an
    // 800-page PDF gets killed mid-run. Only report on whole-percent changes
    // so page count doesn't dictate message volume.
    let lastPct = -1;
    pyodide.globals.set("_progress", (done, total) => {
      const pct = total > 0 ? Math.floor((done / total) * 100) : 0;
      if (pct === lastPct && done !== total) return;
      lastPct = pct;
      post({ type: "convert-progress", done, total });
    });
    let result;
    try {
      result = pyodide
        .runPython("convert(bytes(_pdf_bytes), _progress)")
        .toJs({ dict_converter: Object.fromEntries });
    } finally {
      pyodide.globals.delete("_pdf_bytes");
      pyodide.globals.delete("_progress");
    }
    post({
      type: "result",
      markdown: result.markdown,
      filename: msg.filename,
      pages: result.pages,
      tables: result.tables,
      warnings: result.warnings,
      textChars: result.text_chars,
    });
  } catch (e) {
    const raw = String(e?.message || e || "");
    let key;
    if (/PDFEncryption|password/i.test(raw)) {
      key = "ofsErrEncrypted";
    } else if (/PdfReadError|PDFSyntax|PdfStreamError|invalid pdf/i.test(raw)) {
      key = "ofsErrCorrupted";
    } else if (/MemoryError|oom/i.test(raw)) {
      key = "ofsErrOom";
    } else if (/TypeError|AttributeError|KeyError/i.test(raw)) {
      key = "ofsErrUnsupported";
    } else {
      key = "ofsErrGeneric";
    }
    post({ type: "convert-error", key });
  }
};

init();
