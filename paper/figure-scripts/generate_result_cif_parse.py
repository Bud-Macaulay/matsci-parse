# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "ase==3.30.0", "spglib==2.8.0", "moyopy==0.22.3", "seekpath==2.2.2", "gemmi==0.7.5", "vesin==0.7.0", "matscipy==1.3.1", "xrd-rust==0.3.5"]
# ///
"""CIF parsing: pymatgen, ASE and gemmi against matsci-parse. Compared: composition,
lattice parameters (1e-6 Å, 1e-6°) and positions (every site has a same-element
site of the other within 1e-5 Å, periodic). The Cartesian orientation of the
cell is not compared (a convention).

Usage: uv run generate_result_cif_parse.py <directory with the MC3D CIFs>
Run node generate_result_cif_parse.mjs first. Writes results/cif_parse.json.
"""

from common import *  # noqa: F403
import io

import ase.io
import gemmi
from pymatgen.core import Lattice, Structure
from pymatgen.io.ase import AseAtomsAdaptor

files, texts = load_sample()
mine = load_structures()


def same(a, b):
    if a.composition != b.composition:
        return False
    if any(abs(x - y) > 1e-6 for x, y in zip(a.lattice.parameters, b.lattice.parameters)):
        return False
    for el in a.composition:
        fa = [s.frac_coords for s in a if s.specie == el]
        fb = [s.frac_coords for s in b if s.specie == el]
        if a.lattice.get_all_distances(fa, fb).min(axis=1).max() > 1e-5:
            return False
    return True


def gemmi_parse(text):
    st = gemmi.make_small_structure_from_block(gemmi.cif.read_string(text).sole_block())
    return st.cell, st.get_all_unit_cell_sites()


def as_structure(label, o, i):
    """Every parser's output as a pymatgen Structure (matsci-parse's: results/structures.jsonl)."""
    if label == "matsci-parse":
        return mine[i]
    if label == "ASE":
        return AseAtomsAdaptor.get_structure(o)
    if label == "gemmi":
        cell, sites = o
        lattice = Lattice.from_parameters(cell.a, cell.b, cell.c, cell.alpha, cell.beta, cell.gamma)
        return Structure(lattice, [s.element.name for s in sites], [[s.fract.x, s.fract.y, s.fract.z] for s in sites])
    return o


def compare(label, rec, outputs):
    if label != "pymatgen":
        return None
    ok = [not isinstance(o, dict) and same(m, o) for m, o in zip(mine, outputs)]
    return agreement(files, ok)


run("cif_parse", {
    "pymatgen": (lambda t: Structure.from_str(t, fmt="cif"), texts),
    "ASE": (lambda t: ase.io.read(io.StringIO(t), format="cif"), texts),
    # C++; a small-molecule/inorganic structure with symmetry-expanded sites
    "gemmi": (gemmi_parse, texts),
}, compare, ["pymatgen", "ase", "gemmi"], key=as_structure, same=same)
