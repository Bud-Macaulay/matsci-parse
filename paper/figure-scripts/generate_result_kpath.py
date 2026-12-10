# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "ase==3.30.0", "spglib==2.8.0", "moyopy==0.22.3", "seekpath==2.2.2", "gemmi==0.7.5", "vesin==0.7.0", "matscipy==1.3.1", "xrd-rust==0.3.5"]
# ///
"""High-symmetry k-paths: SeeK-path against matsci-parse. Compared: space group,
extended Bravais lattice, path (segment labels) and number of explicit k-points.

Usage: uv run generate_result_kpath.py <directory with the MC3D CIFs>
Run node generate_result_kpath.mjs first. Writes results/kpath.json.
"""

from common import *  # noqa: F403
import seekpath

files, _ = load_sample()
S = load_structures()
cells = [(s.lattice.matrix, s.frac_coords, [sp.Z for sp in s.species]) for s in S]


def kpath(cell):
    r = seekpath.get_explicit_k_path(cell, with_time_reversal=True, reference_distance=0.025, symprec=1e-3)
    return {
        "spacegroup": r["spacegroup_number"],
        "bravais_extended": r["bravais_lattice_extended"],
        "path": [list(p) for p in r["path"]],
        "nkpoints": len(r["explicit_kpoints_rel"]),
    }


KEYS = ["spacegroup", "bravais_extended", "path", "nkpoints"]


def key(label, o, i):
    return [o.get(k) for k in KEYS]


def compare(label, rec, outputs):
    v = agreement(files, [all(r.get(k) == o.get(k) for k in KEYS) for r, o in zip(rec, outputs)])
    v["agree_spacegroup"] = sum(r.get("spacegroup") == o.get("spacegroup") for r, o in zip(rec, outputs))
    return v


run("kpath", {"seekpath": (kpath, cells)}, compare, ["seekpath", "spglib"], key=key)
