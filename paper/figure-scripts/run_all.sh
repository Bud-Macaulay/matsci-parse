#!/bin/sh
# Every result and figure of the paper's results section, one experiment after
# the other (never in parallel: the timings would disturb each other).
#
# Usage: sh run_all.sh <directory with the MC3D PBEsol-v2 CIFs> [EVERY]
# (EVERY: use every EVERY-th structure, e.g. 33 for a quick run; default all 33 142)
# Needs Node.js and uv; installs the pinned matsci-parse (npm ci).
set -eu
CIFS=$(cd "$1" && pwd)
cd "$(dirname "$0")"
npm ci --no-audit --no-fund
python3 generate_result_sample.py "$CIFS" ${2:-1}
for name in cif_parse cif_write neighbors symmetry kpath xrd neutron match; do
  node --max-old-space-size=16384 "generate_result_$name.mjs" "$CIFS"
  uv run "generate_result_$name.py" "$CIFS"
done
# Not in the pinned release yet: set MATSCI_PARSE=/path/to/matsci-parse/dist/index.js
# (a build with calculateRdf, calculatePdf and calculateElectronPattern).
for name in rdf pdf electron; do
  node --max-old-space-size=16384 "generate_result_$name.mjs" "$CIFS"
  uv run "generate_result_$name.py" "$CIFS"
done
node --max-old-space-size=16384 generate_result_enumeration.mjs
# enumlib's timings need enum.x and makestr.x on PATH (see generate_result_enumeration.py)
if command -v enum.x >/dev/null && command -v makestr.x >/dev/null; then uv run generate_result_enumeration.py; fi
python3 generate_result_tables.py
for plot in generate_plot_*.py; do uv run "$plot"; done
python3 generate_report.py
