# /// script
# requires-python = ">=3.10"
# dependencies = ["matplotlib==3.10.3", "numpy==2.5.5"]
# ///
"""Summary of every timed experiment, one panel per operation (linear axes, each
its own scale): mean time per structure of each library (bar), its p95 (open
circle) and p99 (filled circle), and the mean relative to matsci-parse.

Usage: uv run generate_plot_summary.py   (after all generate_result_* scripts)
Writes ../figures/summary.pdf.
"""

import matplotlib.pyplot as plt

from plotting import COLORS, load, save

EXPERIMENTS = [
    ("cif_parse", "CIF parsing"),
    ("cif_write", "CIF writing"),
    ("neighbors", "Neighbour list (3 Å)"),
    ("symmetry", "Space group"),
    ("kpath", "k-path"),
    ("xrd", "X-ray pattern"),
    ("neutron", "Neutron pattern"),
    ("match", "Structure matching"),
    ("rdf", "RDF (6 Å)"),
    ("pdf", "PDF (10 Å)"),
    ("electron", "Electron diffraction"),
]

fig, axes = plt.subplots(3, 4, figsize=(7.2, 5.8))
for ax, (name, title) in zip(axes.flat, EXPERIMENTS):
    t = load(name)["timings"]
    libs = list(t)
    base = t["matsci-parse"]["stats"]["mean_ms"]
    top = max(v["stats"]["p99_ms"] for v in t.values())
    for y, lib in enumerate(libs):
        s, c = t[lib]["stats"], COLORS.get(lib, "k")
        ax.barh(y, s["mean_ms"], height=0.65, color=c)
        ax.plot(s["p95_ms"], y, "o", ms=4, mec=c, mfc="white", mew=1.1, zorder=3)
        ax.plot(s["p99_ms"], y, "o", ms=4, mec=c, mfc=c, zorder=3)
        if lib != "matsci-parse":
            r = s["mean_ms"] / base
            ax.text(s["p99_ms"] + 0.04 * top, y, f"{r:.2g}×", va="center", fontsize=6.5, color="#333")
    ax.set_yticks(range(len(libs)), libs, fontsize=7)
    ax.invert_yaxis()
    ax.set_xlim(0, top * 1.3)
    ax.set_title(title, fontsize=8, loc="left")
    ax.tick_params(axis="x", labelsize=6.5)
    ax.grid(axis="x", lw=0.3, alpha=0.5)
fig.supxlabel("time per structure (ms): bar mean, ○ p95, ● p99; label: mean relative to matsci-parse", fontsize=7.5)
fig.tight_layout()
save(fig, "summary")
