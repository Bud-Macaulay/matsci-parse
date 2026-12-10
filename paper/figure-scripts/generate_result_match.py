# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "ase==3.30.0", "spglib==2.8.0", "moyopy==0.22.3", "seekpath==2.2.2", "gemmi==0.7.5", "vesin==0.7.0", "matscipy==1.3.1", "xrd-rust==0.3.5"]
# ///
"""Structure matching: pymatgen's StructureMatcher against matsci-parse, each
structure against its 2x1x1 supercell (a match is expected).

Usage: uv run generate_result_match.py <directory with the MC3D CIFs>
Run node generate_result_match.mjs first. Writes results/match.json.
"""

from common import *  # noqa: F403
from pymatgen.analysis.structure_matcher import StructureMatcher

files, _ = load_sample()
S = load_structures()
pairs = [(s, s * (2, 1, 1)) for s in S]
sm = StructureMatcher()


def key(label, o, i):
    return o["matches"] if label == "matsci-parse" else o


def compare(label, rec, outputs):
    v = agreement(files, [r["matches"] == o for r, o in zip(rec, outputs)])
    v["matched_matsciparse"] = sum(r["matches"] is True for r in rec)
    v["matched_reference"] = sum(o is True for o in outputs)
    return v


run("match", {"pymatgen": (lambda p: bool(sm.fit(*p)), pairs)}, compare, ["pymatgen"], key=key)
