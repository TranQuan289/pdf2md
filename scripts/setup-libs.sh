#!/usr/bin/env bash
#
# Populate extension-pyodide/lib/ with the pinned Pyodide runtime + wheels.
# These are git-ignored (~21 MB) and must match the versions referenced by
# extension-pyodide/constants.js. Re-run after bumping any version below.
#
# Usage:  ./scripts/setup-libs.sh
#
set -euo pipefail

# --- Pinned versions (keep in sync with constants.js / offscreen.js) ---------
PYODIDE_VERSION="0.29.4"
CDN="https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PYO="$ROOT/extension-pyodide/lib/pyodide"
WHL="$ROOT/extension-pyodide/lib/wheels"
mkdir -p "$PYO" "$WHL"

# --- 1. Pyodide runtime core files -------------------------------------------
for f in pyodide.mjs pyodide.asm.js pyodide.asm.wasm python_stdlib.zip pyodide-lock.json; do
  echo "↓ pyodide/$f"
  curl -fsSL --retry 3 --retry-delay 1 "$CDN/$f" -o "$PYO/$f"
done

# --- 2. Pyodide package wheels actually loaded -------------------------------
# These are PYODIDE_PACKAGES (micropip, cryptography, cffi, pycparser) plus
# their transitive deps (packaging, six). Pillow is DELIBERATELY excluded:
# pdfplumber is installed with deps=False and never calls .to_image(), so the
# ~1 MB Pillow wheel would be pure dead weight in the .crx.
PYODIDE_WHEELS=(
  "micropip-0.11.1-py3-none-any.whl"
  "packaging-26.2-py3-none-any.whl"
  "cryptography-46.0.3-cp313-abi3-pyemscripten_2025_0_wasm32.whl"
  "cffi-1.17.1-cp313-cp313-pyemscripten_2025_0_wasm32.whl"
  "pycparser-2.22-py3-none-any.whl"
  "six-1.17.0-py2.py3-none-any.whl"
)
for w in "${PYODIDE_WHEELS[@]}"; do
  echo "↓ pyodide/$w"
  curl -fsSL --retry 3 --retry-delay 1 "$CDN/$w" -o "$PYO/$w"
done

# --- 3. Custom pure-Python wheels from PyPI (the converter's parsers) ---------
echo "↓ wheels/ (charset-normalizer, pdfminer.six, pdfplumber)"
python3 -m pip download --no-deps --only-binary=:all: --dest "$WHL" \
  "charset-normalizer==3.4.4" "pdfminer.six==20260107" "pdfplumber==0.10.4"

echo
echo "✓ lib/ populated for Pyodide ${PYODIDE_VERSION} (Pillow intentionally excluded)."
du -sh "$ROOT/extension-pyodide/lib"
