# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "ase==3.30.0"]
# ///
"""Radial distribution functions: ASE's get_rdf against matsci-parse, total and
partial g(r) (r <= 6 A, 120 bins). ASE only accepts cells at least 2 rmax thick,
so it runs on the smallest supercell it accepts (g(r) is the same, per atom;
its time is for that larger cell). Compared: every bin, total and partials, to 1e-9.

Usage: uv run generate_result_rdf.py <directory with the MC3D CIFs>
Run node generate_result_rdf.mjs first. Writes results/rdf.json.
"""

from common import *  # noqa: F403
from ase.geometry.rdf import get_rdf

RMAX, NBINS = 6.0, 120
files, _ = load_sample()
S = load_structures()


def ase_cell(s):
    atoms = to_ase(s)
    reps = []
    for k in range(3):
        c = atoms.cell
        h = atoms.cell.volume / np.linalg.norm(np.cross(c[(k + 1) % 3], c[(k + 2) % 3]))
        reps.append(int(np.ceil(2 * RMAX / h)) if h < 2 * RMAX else 1)
    return atoms.repeat(reps)


A = [ase_cell(s) for s in S]  # untimed: the supercell is ASE's limitation, not part of its work


def ase_rdf(atoms):
    els = sorted(set(atoms.get_chemical_symbols()))
    g = get_rdf(atoms, RMAX, NBINS, no_dists=True)
    partials = {f"{a}-{b}": get_rdf(atoms, RMAX, NBINS, elements=(a, b), no_dists=True) for i, a in enumerate(els) for b in els[i:]}
    return {"g": g, "partials": partials}


def key(label, o, i):
    return o


def same(a, b):
    if np.abs(np.asarray(a["g"]) - np.asarray(b["g"])).max() > 1e-9 or set(a["partials"]) != set(b["partials"]):
        return False
    return all(np.abs(np.asarray(a["partials"][k]) - np.asarray(b["partials"][k])).max() <= 1e-9 for k in a["partials"])


def compare(label, rec, outputs):
    totals = [np.abs(np.asarray(r["g"]) - o["g"]).max() for r, o in zip(rec, outputs)]
    return agreement(files, [same(r, o) for r, o in zip(rec, outputs)]) | {
        "check": "every bin of the total and partial g(r), 1e-9",
        "max_total_diff": max(totals),
        "total_agree": int(sum(t <= 1e-9 for t in totals)),
    }


run("rdf", {"ASE": (ase_rdf, A)}, compare, ["ase"], key=key, same=same)
