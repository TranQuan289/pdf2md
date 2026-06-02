# Privacy Policy — PDF to MD

_Last updated: 2026-06-01_

**PDF to MD does not collect, store, transmit, or share any personal data.**

## What the extension does

PDF to MD converts the PDF in your current browser tab into a Markdown (`.md`)
file. All processing happens **locally inside your browser** using a Python
runtime (Pyodide) bundled with the extension. Your documents never leave your
device.

## Data handling

- **No servers.** The extension has no backend. Nothing you convert is uploaded
  anywhere.
- **No analytics or tracking.** There is no telemetry, no third-party scripts,
  and no advertising.
- **The only network request** the extension makes is to fetch the PDF you are
  already viewing, from the same URL your browser is already showing — so the
  resulting Markdown can be generated. This is required for the core feature and
  goes only to the site hosting your PDF, never to us.
- **Local storage** is used solely to remember lightweight UI state (e.g. whether
  the runtime has been used before, the detected filename for the current tab) so
  the extension can start faster. This data stays on your device and is removed
  when you uninstall the extension.

## Permissions

- `activeTab` / `<all_urls>` — required to read and fetch the PDF in the tab you
  are viewing, since a PDF can be hosted on any website. The extension only acts
  on the tab you explicitly invoke it on.
- `downloads` — to save the generated `.md` file.
- `offscreen` / `storage` — to run the local Python runtime and cache lightweight
  UI state as described above.

## Contact

Questions: <https://github.com/TranQuan289/pdf2md/issues>
