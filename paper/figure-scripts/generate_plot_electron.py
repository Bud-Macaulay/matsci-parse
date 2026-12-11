# /// script
# requires-python = ">=3.10"
# dependencies = ["matplotlib==3.10.3", "numpy==2.5.5"]
# ///
"""Electron diffraction ([001], 200 kV): time per structure against cell size, and the distribution of the times.

Usage: uv run generate_plot_electron.py   (after generate_result_electron.*)
Writes ../figures/electron.pdf.
"""

import matplotlib.pyplot as plt

from plotting import distribution, save, timing_vs_size

fig, (a, b) = plt.subplots(1, 2, figsize=(6.3, 2.5))
timing_vs_size(a, "electron", "(a) Electron diffraction ([001], 200 kV)")
distribution(b, "electron")
b.set_title("(b) distribution (○ p95, ● p99)", fontsize=8, loc="left")
fig.tight_layout()
save(fig, "electron")
