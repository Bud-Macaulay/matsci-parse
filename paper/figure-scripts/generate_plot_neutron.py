# /// script
# requires-python = ">=3.10"
# dependencies = ["matplotlib==3.10.3", "numpy==2.5.5"]
# ///
"""Neutron powder patterns: time per structure against cell size, and the distribution of the times.

Usage: uv run generate_plot_neutron.py   (after generate_result_neutron.*)
Writes ../figures/neutron.pdf.
"""

import matplotlib.pyplot as plt

from plotting import distribution, save, timing_vs_size

fig, (a, b) = plt.subplots(1, 2, figsize=(6.3, 2.5))
timing_vs_size(a, "neutron", "(a) Neutron powder patterns")
distribution(b, "neutron")
b.set_title("(b) distribution (○ p95, ● p99)", fontsize=8, loc="left")
fig.tight_layout()
save(fig, "neutron")
