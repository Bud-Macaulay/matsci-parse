# /// script
# requires-python = ">=3.10"
# dependencies = ["matplotlib==3.10.3", "numpy==2.5.5"]
# ///
"""Neighbour lists (3 Å): time per structure against cell size, and the distribution of the times.

Usage: uv run generate_plot_neighbors.py   (after generate_result_neighbors.*)
Writes ../figures/neighbors.pdf.
"""

import matplotlib.pyplot as plt

from plotting import distribution, save, timing_vs_size

fig, (a, b) = plt.subplots(1, 2, figsize=(6.3, 2.5))
timing_vs_size(a, "neighbors", "(a) Neighbour lists (3 Å)")
distribution(b, "neighbors")
b.set_title("(b) distribution (○ p95, ● p99)", fontsize=8, loc="left")
fig.tight_layout()
save(fig, "neighbors")
