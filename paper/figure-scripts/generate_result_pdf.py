# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "diffpy.srreal==1.5.1", "diffpy.structure==3.5.1"]
# ///
"""Pair distribution functions: diffpy-cmi's PDFCalculator against matsci-parse,
G(r) for 0 <= r < 10 A (step 0.01 A), U_iso = 0.005 A^2, X-ray weights as
electron counts (diffpy's "electronnumber" table; matsci-parse's f(0) = Z).
Compared: max |dG| / max |G| <= 1e-4 (diffpy truncates Gaussian tails a little
earlier: ~6e-6 is expected).

Usage: uv run generate_result_pdf.py <directory with the MC3D CIFs>
Run node generate_result_pdf.mjs first. Writes results/pdf.json.
"""

from common import *  # noqa: F403
from diffpy.srreal.pdfcalculator import PDFCalculator
from diffpy.structure import Atom, Lattice, Structure as DiffpyStructure

files, _ = load_sample()
S = load_structures()


def to_diffpy(s):
    L = s.lattice
    d = DiffpyStructure([Atom(site.specie.symbol, site.frac_coords) for site in s], lattice=Lattice(*L.abc, *L.angles))
    for atom in d:
        atom.Uisoequiv = 0.005
    return d


D = [to_diffpy(s) for s in S]  # untimed conversion
calc = PDFCalculator(rmin=0.0, rmax=10.0, rstep=0.01)
calc.scatteringfactortable = "electronnumber"


def pdf(d):
    return calc(d)[1].copy()


def key(label, o, i):
    return np.asarray(o["g"] if label == "matsci-parse" else o)


def same(a, b):
    return a.shape == b.shape and np.abs(a - b).max() <= 1e-4 * max(1.0, np.abs(b).max())


def compare(label, rec, outputs):
    rel = [np.abs(np.asarray(r["g"]) - o).max() / max(1.0, np.abs(o).max()) for r, o in zip(rec, outputs) if not isinstance(o, dict)]
    return agreement(files, [not isinstance(o, dict) and same(np.asarray(r["g"]), o) for r, o in zip(rec, outputs)]) | {
        "check": "max |dG| / max |G| <= 1e-4",
        "max_rel_diff": max(rel),
        "median_rel_diff": float(np.median(rel)),
    }


run("pdf", {"diffpy": (pdf, D)}, compare, ["diffpy.srreal", "diffpy.structure"], key=key, same=same)
