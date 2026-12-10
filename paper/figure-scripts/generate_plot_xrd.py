# /// script
# requires-python = ">=3.10"
# dependencies = ["matplotlib==3.10.3", "numpy==2.5.5"]
# ///
"""X-ray powder patterns: an example pattern of matsci-parse against pymatgen, the time per structure against cell size, and the distribution of the times.

Usage: uv run generate_plot_xrd.py   (after generate_result_xrd.*)
Writes ../figures/xrd.pdf.
"""

import matplotlib.pyplot as plt

from plotting import distribution, save, timing_vs_size
import json

import numpy as np

from plotting import COLORS, RESULTS, nsites_of, per_structure

EXAMPLE_ATOMS = 20  # the example: the first sample structure with about this many atoms

js = per_structure("xrd")
n = nsites_of("xrd")
i = int(np.argmin(np.abs(n - EXAMPLE_ATOMS)))
ex = js[i]

fig, (p, a, b) = plt.subplots(1, 3, figsize=(7.0, 2.4), gridspec_kw={"width_ratios": [1.3, 1, 1]})
p.vlines(ex["two_theta"], 0, ex["intensity"], color=COLORS["matsci-parse"], lw=0.8, label="matsci-parse")
ref = json.loads((RESULTS / "xrd.json").read_text()).get("example")
if ref:
    p.vlines(ref["two_theta"], 0, -np.asarray(ref["intensity"]), color=COLORS["pymatgen"], lw=0.8, label="pymatgen")
p.axhline(0, color="k", lw=0.4)
p.set_xlabel("2θ (°), Cu Kα")
p.set_ylabel("intensity (scaled)")
p.set_title(f"(a) {ex['file'].split('_')[0]}", fontsize=8, loc="left")
p.legend(fontsize=7, loc="upper right")
timing_vs_size(a, "xrd", "(b) time per structure")
distribution(b, "xrd")
b.set_title("(c) distribution (○ p95, ● p99)", fontsize=8, loc="left")
fig.tight_layout()
save(fig, "xrd")
