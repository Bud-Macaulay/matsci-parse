# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "ase==3.30.0", "spglib==2.8.0", "moyopy==0.22.3", "seekpath==2.2.2", "gemmi==0.7.5", "vesin==0.7.0", "matscipy==1.3.1", "xrd-rust==0.3.5"]
# ///
"""CIF writing: pymatgen and ASE against matsci-parse. Each writer's file is read
back by pymatgen and compared pairwise (the round trip of matsci-parse's own
reader is checked on the JS side).

Usage: uv run generate_result_cif_write.py <directory with the MC3D CIFs>
Run node generate_result_cif_write.mjs first. Writes results/cif_write.json.
"""

from common import *  # noqa: F403
import io

import ase.io
from pymatgen.core import Structure
from pymatgen.io.cif import CifWriter

files, _ = load_sample()
S = load_structures()
A = [to_ase(s) for s in S]


def ase_cif(atoms):
    f = io.BytesIO()
    ase.io.write(f, atoms, format="cif")
    return f.getvalue()


def read_back(label, o, i):
    """The written file, read by pymatgen."""
    text = o["cif"] if label == "matsci-parse" else (o.decode() if isinstance(o, bytes) else o)
    return Structure.from_str(text, fmt="cif")


def same(a, b):
    """Same composition, lattice parameters (1e-4) and fractional positions (1e-4 Å, periodic)."""
    if a.composition != b.composition or any(abs(x - y) > 1e-4 for x, y in zip(a.lattice.parameters, b.lattice.parameters)):
        return False
    return all(a.lattice.get_all_distances([s.frac_coords for s in a if s.specie == el],
                                           [s.frac_coords for s in b if s.specie == el]).min(axis=1).max() < 1e-4
               for el in a.composition)


def compare(label, rec, outputs):
    if label == "pymatgen":  # report matsci-parse's round trip once
        return agreement(files, [r["round_trip"] for r in rec]) | {"check": "matsci-parse read-back"}
    return None


run("cif_write", {
    "pymatgen": (lambda s: str(CifWriter(s)), S),
    "ASE": (ase_cif, A),
}, compare, ["pymatgen", "ase"], key=read_back, same=same)
