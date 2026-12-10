# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "ase==3.30.0", "spglib==2.8.0", "moyopy==0.22.3", "seekpath==2.2.2", "gemmi==0.7.5", "vesin==0.7.0", "matscipy==1.3.1", "xrd-rust==0.3.5"]
# ///
"""X-ray powder patterns: pymatgen and xrd-rust against matsci-parse. Compared, per
structure: number of peaks (scaled intensity >= 1e-3), then the largest differences of the peak
positions (2θ, degrees) and scaled intensities (max 100).

Usage: uv run generate_result_xrd.py <directory with the MC3D CIFs>
Run node generate_result_xrd.mjs first. Writes results/xrd.json.
"""

from common import *  # noqa: F403
from pymatgen.analysis.diffraction.xrd import XRDCalculator
from xrd_rust_calculator import XRDCalculatorRust

files, _ = load_sample()
S = load_structures()
calc = XRDCalculator()
# xrd-rust (pymatgen's algorithm, Rust kernels): serial, as every other timing here
rust = XRDCalculatorRust(wavelength="CuKa", symprec=0, parallel=False, use_simd=True)


def pattern_with(c):
    def pattern(s):
        p = c.get_pattern(s)
        return {"two_theta": list(map(float, p.x)), "intensity": list(map(float, p.y))}

    return pattern


# pymatgen's SCALED_INTENSITY_TOL: weaker peaks are not reported by pymatgen
# (xrd-rust keeps them), so the patterns are compared above it
MIN_INTENSITY = 1e-3


def strong(p):
    keep = [i for i, y in enumerate(p["intensity"]) if y >= MIN_INTENSITY]
    return {**p, "two_theta": [p["two_theta"][i] for i in keep], "intensity": [p["intensity"][i] for i in keep]}



def same_pattern(a, b):
    """Same peaks (above MIN_INTENSITY): positions within 1e-4 degrees, scaled intensities within 0.01."""
    return len(a["two_theta"]) == len(b["two_theta"]) and all(
        abs(x - u) < 1e-4 for x, u in zip(a["two_theta"], b["two_theta"])) and all(
        abs(y - v) < 1e-2 for y, v in zip(a["intensity"], b["intensity"]))


def compare(label, rec, outputs):
    both = [(strong(r), strong(o)) for r, o in zip(rec, outputs) if "error" not in r and "error" not in o]
    same = [len(r["two_theta"]) == len(o["two_theta"]) for r, o in both]
    d2t = [max((abs(x - y) for x, y in zip(r["two_theta"], o["two_theta"])), default=0) for (r, o), ok in zip(both, same) if ok]
    dI = [max((abs(x - y) for x, y in zip(r["intensity"], o["intensity"])), default=0) for (r, o), ok in zip(both, same) if ok]
    return agreement([r["file"] for r, _ in both], same) | {
        "check": "same number of peaks",
        "max_two_theta_diff_deg": max(d2t),
        "max_intensity_diff": max(dI),
        "failed_matsciparse": [r["file"] for r in rec if "error" in r],
        "failed_reference": [f for f, o in zip(files, outputs) if "error" in o],
    }


# the example pattern of generate_plot_xrd.py: the sample structure closest to 20 atoms
example = min(range(len(S)), key=lambda i: abs(len(S[i]) - 20))
run("xrd", {"pymatgen": (pattern_with(calc), S), "xrd-rust": (pattern_with(rust), S)}, compare, ["pymatgen", "xrd-rust"], key=lambda lab, o, i: strong(o), same=same_pattern, example=pattern_with(calc)(S[example]) | {"file": files[example]})
