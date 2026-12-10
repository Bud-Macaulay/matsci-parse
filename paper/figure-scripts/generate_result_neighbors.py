# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "ase==3.30.0", "spglib==2.8.0", "moyopy==0.22.3", "seekpath==2.2.2", "gemmi==0.7.5", "vesin==0.7.0", "matscipy==1.3.1", "xrd-rust==0.3.5"]
# ///
"""Neighbour lists within 3 Å: pymatgen, ASE, matscipy and vesin against matsci-parse (number
of ordered pairs, both directions, periodic images included).

Usage: uv run generate_result_neighbors.py <directory with the MC3D CIFs>
Run node generate_result_neighbors.mjs first. Writes results/neighbors.json.
"""

from common import *  # noqa: F403
import numpy as np
from ase.neighborlist import neighbor_list
from matscipy.neighbours import neighbour_list as matscipy_list
from vesin import NeighborList

CUTOFF = 3.0
files, _ = load_sample()
S = load_structures()
A = [to_ase(s) for s in S]


vesin = NeighborList(cutoff=CUTOFF, full_list=True)
V = [(np.ascontiguousarray(s.cart_coords), np.ascontiguousarray(s.lattice.matrix)) for s in S]


def key(label, o, i):
    return o["pairs"] if label == "matsci-parse" else o


def compare(label, rec, outputs):
    return agreement(files, [r["pairs"] == o for r, o in zip(rec, outputs)])


run("neighbors", {
    "pymatgen": (lambda s: sum(len(n) for n in s.get_all_neighbors(CUTOFF)), S),
    "ASE": (lambda a: len(neighbor_list("i", a, CUTOFF)), A),
    "matscipy": (lambda a: len(matscipy_list("i", a, CUTOFF)), A),
    "vesin": (lambda v: len(vesin.compute(points=v[0], box=v[1], periodic=True, quantities="i")[0]), V),
}, compare, ["pymatgen", "ase", "matscipy", "vesin"], key=key)
