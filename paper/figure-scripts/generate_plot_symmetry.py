# /// script
# requires-python = ">=3.10"
# dependencies = ["matplotlib==3.10.3", "numpy==2.5.5"]
# ///
"""Space-group determination: time per structure against cell size, and the distribution of the times.

Usage: uv run generate_plot_symmetry.py   (after generate_result_symmetry.*)
Writes ../figures/symmetry.pdf.
"""

import matplotlib.pyplot as plt

from plotting import distribution, save, timing_vs_size

fig, (a, b) = plt.subplots(1, 2, figsize=(6.3, 2.5))
timing_vs_size(a, "symmetry", "(a) Space-group determination")
distribution(b, "symmetry")
b.set_title("(b) distribution (○ p95, ● p99)", fontsize=8, loc="left")
fig.tight_layout()
save(fig, "symmetry")
