"""Shared style and panels of the generate_plot_*.py scripts."""

import json
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np

HERE = Path(__file__).parent
RESULTS = HERE / "results"
FIGURES = HERE.parent / "figures"

# one colour per library, the same in every figure
COLORS = {
    "matsci-parse": "#1f5f8b",
    "pymatgen": "#c8553d",
    "ASE": "#e9a03b",
    "gemmi": "#6c8f3c",
    "spglib": "#8a5a9b",
    "moyopy": "#b39cd0",
    "seekpath": "#5b8e7d",
    "matscipy": "#7a7a7a",
    "vesin": "#3b9ab2",
    "xrd-rust": "#a63d6b",
}

plt.rcParams.update({
    "font.size": 8,
    "font.family": "serif",
    "axes.spines.top": False,
    "axes.spines.right": False,
    "axes.linewidth": 0.6,
    "legend.frameon": False,
    "savefig.bbox": "tight",
    "savefig.dpi": 300,
})


def load(name):
    return json.loads((RESULTS / f"{name}.json").read_text())


def nsites_of(result):
    """Atoms per structure, in sample order (from the slowest lists is not enough: read the JS file)."""
    return np.array([r["nsites"] for r in per_structure(result)])


def per_structure(name):
    """matsci-parse's per-structure records (results/<name>-matsciparse.jsonl)."""
    with open(RESULTS / f"{name}-matsciparse.jsonl") as f:
        return [json.loads(line) for line in f]


def timing_vs_size(ax, name, title=None):
    """Per-structure time against the number of atoms (linear axes), one series per
    library: points are structures, lines the medians in bins of BIN atoms."""
    r = load(name)
    n = nsites_of(name)
    BIN = 8
    edges = np.arange(0, n.max() + BIN, BIN)
    for lib, t in r["timings"].items():
        ms = np.asarray(t["per_structure_ms"])
        c = COLORS.get(lib, "k")
        ax.scatter(n, ms, s=2, color=c, alpha=0.2, lw=0, rasterized=True)
        idx = np.digitize(n, edges)
        xs = [n[idx == i].mean() for i in np.unique(idx)]
        ys = [np.median(ms[idx == i]) for i in np.unique(idx)]
        ax.plot(xs, ys, color=c, lw=1.6, label=lib)
    ax.set_xlim(left=0)
    ax.set_ylim(bottom=0, top=clip_ms(r) * 1.05)
    ax.set_xlabel("atoms in the cell")
    ax.set_ylabel("time per structure (ms)")
    ax.grid(which="major", lw=0.3, alpha=0.5)
    ax.legend(fontsize=7)
    if title:
        ax.set_title(title, fontsize=8, loc="left")


def clip_ms(result):
    """Upper limit of the linear time axes: just above the largest p99 of any library
    (the slowest 1% of a library may lie beyond; their values are in the result files)."""
    return 1.15 * max(t["stats"]["p99_ms"] for t in result["timings"].values())


def distribution(ax, name):
    """Cumulative distribution of the per-structure times (linear axes, clipped at clip_ms):
    p95 open circle, p99 filled circle."""
    r = load(name)
    for lib, t in r["timings"].items():
        ms = np.sort(t["per_structure_ms"])
        c = COLORS.get(lib, "k")
        ax.plot(ms, np.arange(1, ms.size + 1) / ms.size, color=c, lw=1.4, label=lib)
        ax.plot(t["stats"]["p95_ms"], 0.95, "o", ms=4.5, mec=c, mfc="white", mew=1.1, zorder=3)
        ax.plot(t["stats"]["p99_ms"], 0.99, "o", ms=4.5, mec=c, mfc=c, zorder=3)
    ax.set_xlim(0, clip_ms(r))
    ax.set_ylim(0, 1.02)
    ax.set_xlabel("time per structure (ms)")
    ax.set_ylabel("fraction of structures")
    ax.grid(which="major", lw=0.3, alpha=0.5)


def save(fig, name):
    FIGURES.mkdir(exist_ok=True)
    out = FIGURES / f"{name}.pdf"
    fig.savefig(out)
    fig.savefig(FIGURES / f"{name}.png", dpi=150)  # for REPORT.md
    print("wrote", out)
