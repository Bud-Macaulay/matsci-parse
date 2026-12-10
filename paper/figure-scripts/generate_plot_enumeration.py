# /// script
# requires-python = ">=3.10"
# dependencies = ["matplotlib==3.10.3", "numpy==2.5.5"]
# ///
"""Derivative-structure enumeration on bcc, three compositions: run time against
supercell size (linear axes). matsci-parse (solid) and enumlib four ways
(dashed/dotted). Under each size, the number of distinct structures (the same
for every method: see the table).

Usage: uv run generate_plot_enumeration.py   (after generate_result_enumeration.*)
Writes ../figures/enumeration.pdf.
"""

import json

import matplotlib.pyplot as plt

from plotting import COLORS, RESULTS, save

PANELS = [("bcc A1/2 B1/2", "A$_{1/2}$B$_{1/2}$"),
          ("bcc A1/4 B3/4", "A$_{1/4}$B$_{3/4}$"),
          ("bcc A1/3 B1/3 C1/3", "A$_{1/3}$B$_{1/3}$C$_{1/3}$")]

# enumlib, four ways (see generate_result_enumeration.py)
WAYS = [("enum.x", "^:", "#e9a03b"),
        ("enum.x + makestr.x", "v-.", "#c8553d"),
        ("pymatgen EnumlibAdaptor", "s--", "#8a5a9b"),
        ("pymatgen transformation", "D--", "#5b8e7d")]

def short(n):
    """A count for a tick label: 391, 3.0k, 26k, 676k."""
    return str(n) if n < 1000 else f"{n / 1000:.1f}k" if n < 10_000 else f"{n / 1000:.0f}k"


msp = json.loads((RESULTS / "enumeration-matsciparse.json").read_text())["cases"]
ref_file = RESULTS / "enumeration.json"
ref = json.loads(ref_file.read_text())["cases"] if ref_file.exists() else []

fig, axes = plt.subplots(1, 3, figsize=(7.0, 3.0))
for ax, (key, title) in zip(axes, PANELS):
    m = [c for c in msp if c["parent"] == key]
    e = [c for c in ref if c["parent"] == key]
    x = [c["size"] for c in m]
    ax.plot(x, [c["ms"] / 1000 for c in m], "-", color=COLORS["matsci-parse"], lw=1.8, label="matsci-parse")
    for way, style, color in WAYS:
        w = [c for c in e if c["way"] == way]
        if w:
            ax.plot([c["size"] for c in w], [c["ms"] / 1000 for c in w], style, color=color, ms=3, lw=1.3,
                    label=f"enumlib: {way}")
    # ticks at multiples of 4 (of 3 for the ternary), with the number of structures below
    step = 3 if len(key.split()) == 4 else 4
    ticks = [c for c in m if c["size"] % step == 0]
    ax.set_xticks([c["size"] for c in ticks], [f"{c['size']}\n{short(c['count'])}" for c in ticks], fontsize=7)
    ax.set_title(f"bcc, {title}", fontsize=8.5)
    ax.set_ylim(bottom=0)
    ax.grid(which="major", lw=0.3, alpha=0.5)
axes[0].set_ylabel("time (s)")
fig.supxlabel("supercell size (parent cells)\nnumber of distinct structures", fontsize=7.5, y=0.02)
fig.legend(*axes[0].get_legend_handles_labels(), loc="upper center", ncol=3, fontsize=7, bbox_to_anchor=(0.5, 1.05))
fig.tight_layout(rect=(0, 0.04, 1, 0.9))
save(fig, "enumeration")
