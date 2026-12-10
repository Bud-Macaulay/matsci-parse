"""Select the benchmark sample: every MC3D (PBEsol v2) CIF by id, or every EVERY-th
(e.g. 33 for a quick run of 1005 of 33 142).

Usage: python generate_result_sample.py <dir with the MC3D CIFs> [EVERY]
Writes results/sample.txt (one file name per line).
"""

import sys
from pathlib import Path

cifs = sorted(
    (p.name for p in Path(sys.argv[1]).glob("mc3d-*.cif")),
    key=lambda n: int(n.split("-")[1].split("_")[0]),
)
every = int(sys.argv[2]) if len(sys.argv) > 2 else 1
out = Path(__file__).with_name("results") / "sample.txt"
out.parent.mkdir(exist_ok=True)
out.write_text("\n".join(cifs[::every]) + "\n")
print(f"{len(cifs[::every])} of {len(cifs)} structures -> {out}")
