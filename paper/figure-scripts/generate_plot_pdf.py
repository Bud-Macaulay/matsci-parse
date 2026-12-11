# /// script
# requires-python = ">=3.10"
# dependencies = ["matplotlib==3.10.3", "numpy==2.5.5"]
# ///
"""Pair distribution function (0–10 Å): time per structure against cell size, and the distribution of the times.

Usage: uv run generate_plot_pdf.py   (after generate_result_pdf.*)
Writes ../figures/pdf.pdf.
"""

import matplotlib.pyplot as plt

from plotting import distribution, save, timing_vs_size

fig, (a, b) = plt.subplots(1, 2, figsize=(6.3, 2.5))
timing_vs_size(a, "pdf", "(a) Pair distribution function (0–10 Å)")
distribution(b, "pdf")
b.set_title("(b) distribution (○ p95, ● p99)", fontsize=8, loc="left")
fig.tight_layout()
save(fig, "pdf")
