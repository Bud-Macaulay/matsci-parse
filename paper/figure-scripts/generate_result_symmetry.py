# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "ase==3.30.0", "spglib==2.8.0", "moyopy==0.22.3", "seekpath==2.2.2", "gemmi==0.7.5", "vesin==0.7.0", "matscipy==1.3.1", "xrd-rust==0.3.5"]
# ///
"""Space groups: spglib and moyopy (native moyo) against matsci-parse (moyo,
WebAssembly), at the same tolerance.

Usage: uv run generate_result_symmetry.py <directory with the MC3D CIFs>
Run node generate_result_symmetry.mjs first. Writes results/symmetry.json.
"""

from common import *  # noqa: F403
import moyopy
import spglib

SYMPREC = 1e-3
files, _ = load_sample()
S = load_structures()
cells = [(s.lattice.matrix, s.frac_coords, [sp.Z for sp in s.species]) for s in S]
mcells = [moyopy.Cell(c[0].tolist(), c[1].tolist(), c[2]) for c in cells]


def key(label, o, i):
    return o["spacegroup"] if label == "matsci-parse" else o


def compare(label, rec, outputs):
    return agreement(files, [r["spacegroup"] == o for r, o in zip(rec, outputs)])


run("symmetry", {
    "spglib": (lambda c: spglib.get_symmetry_dataset(c, symprec=SYMPREC).number, cells),
    "moyopy": (lambda c: moyopy.MoyoDataset(c, symprec=SYMPREC).number, mcells),
}, compare, ["spglib", "moyopy"], key=key)
