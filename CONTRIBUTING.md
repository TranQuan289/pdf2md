# Contributing to PDF to MD

A Chrome MV3 extension that converts the current PDF tab to Markdown, 100%
locally via [Pyodide](https://pyodide.org) + [pdfplumber](https://github.com/jsvine/pdfplumber).

## Repo layout

```
extension-pyodide/      # the extension (this folder is what gets zipped)
  manifest.json
  popup.html/js/css     # popup UI
  export.js             # pure Markdown → TOC / HTML / JSON transforms (no deps)
  background.js         # service worker (offscreen lifecycle, downloads)
  offscreen.js          # loads Pyodide, runs the converter
  constants.js          # pinned package/version config
  python/converter.py   # PDF → Markdown engine
  _locales/{en,vi}/     # UI strings (chrome.i18n)
  lib/                  # Pyodide runtime + wheels (git-ignored, ~21 MB)
tests/                  # vitest (JS) + pytest (converter.py)
scripts/setup-libs.sh   # downloads lib/ at the pinned versions
```

## Prerequisites

- Node 20+ and npm
- Python 3.13 (the converter targets the same runtime Pyodide ships)
- `curl` (for `setup-libs.sh`)

## First-time setup

```bash
npm install
./scripts/setup-libs.sh        # populates extension-pyodide/lib/
pip install -r requirements-dev.txt
```

`lib/` is **not** committed (it is large and reproducible). `setup-libs.sh`
fetches the exact pinned files. **Pillow is intentionally excluded** — pdfplumber
is installed with `deps=False` and never calls `.to_image()`, so shipping it
would just add ~1 MB to the package.

## Running the extension locally

1. `chrome://extensions` → enable **Developer mode**.
2. **Load unpacked** → select `extension-pyodide/`.
3. Open a PDF in a tab, click the extension icon, **Convert to .md**.
4. For local files, enable **Allow access to file URLs** in the extension's
   details page.

> Load-unpacked dev mode is more permissive than a packed install — before any
> Web Store upload, re-test against real `file://`, `blob:`, and `https://` PDFs.

## Tests & lint

```bash
npm test          # JS (vitest): popup / background / offscreen / constants
npm run test:py   # Python (pytest): converter.py
npm run test:all  # both
npm run lint      # ESLint (flat config) over extension-pyodide / scripts / tests
npm run format    # Prettier --write across the repo
```

CI (`.github/workflows/test.yml`) runs `npm run lint` then `npm test` on the JS
job, plus pytest on the Python job, for every push and PR. A `simple-git-hooks`
pre-commit hook (installed by `npm install`) runs `npm run lint && npm test`
locally before each commit.

## Icons & store assets

```bash
npm run icons         # regenerate extension-pyodide/icons/icon{16,48,128}.png (needs Pillow)
npm run screenshots   # regenerate store-assets/ (needs Google Chrome on macOS)
```

- **Icons** are drawn procedurally by `extension-pyodide/icons/make_icons.py`
  (brand gradient + folded document + export arrow, supersampled).
- **Store assets** (`scripts/screenshots.mjs`) render the popup inline via an
  `<iframe srcdoc>` on a branded stage, screenshot it with headless Chrome at 2x,
  then `sips` down to the exact Chrome Web Store sizes: four 1280×800 screenshots,
  a 1400×560 marquee and a 440×280 small tile. Override the browser path with
  `CHROME=/path/to/chrome npm run screenshots`.

## Versioning & release

> The extension version lives in `extension-pyodide/manifest.json` (e.g. `0.1.4`)
> — that's the one users and the Web Store see. `package.json`'s `version` must
> match it; a test in `tests/constants.test.js` enforces the parity.

1. Bump `version` in **both** `extension-pyodide/manifest.json` and `package.json`.
2. If you change the Pyodide version or any wheel, update the pins in **both**
   `extension-pyodide/constants.js` and `scripts/setup-libs.sh`, then re-run the
   script.
3. `npm run test:all` must be green.
4. Zip the extension folder (Pillow excluded, version taken from package.json):
   ```bash
   npm run build:zip
   ```
5. Upload the zip to the Chrome Web Store. See `PRIVACY.md` for the required
   privacy disclosure (the `<all_urls>` host permission is needed to fetch the
   PDF in whatever tab the user invokes the extension on).

## Code style

Match the surrounding code: 2-space indent for JS/HTML/CSS, 4-space for Python.
Keep it small — fewer lines, fewer bugs, lighter package. JS is linted with
ESLint (`eslint.config.js`) and formatted with Prettier (`.prettierrc.json`);
run `npm run lint` / `npm run format` before pushing. User-facing UI strings
live in `extension-pyodide/_locales/{en,vi}/messages.json` — add new strings to
**both** locales and reference them via `chrome.i18n.getMessage(...)`, never
hard-code them in popup/offscreen JS or HTML.
