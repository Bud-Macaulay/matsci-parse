# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3", "pandas"]
# ///
"""Electron diffraction: pymatgen's TEMCalculator against matsci-parse ([001]
zone, 200 kV). pymatgen takes Miller indices in [-10, 11] (sic), matsci-parse
|g| <= 1 A^-1; the spots both select are compared: the same set, d-spacings,
intensities normalized to their strongest (1e-9), and the spot geometry up to
a rotation or reflection (each code orients the pattern its own way; 1e-9 of
the pattern size).

Usage: uv run generate_result_electron.py <directory with the MC3D CIFs>
Run node generate_result_electron.mjs first. Writes results/electron.json.
"""

from common import *  # noqa: F403
from pymatgen.analysis.diffraction.tem import TEMCalculator

GMAX = 1.0
files, _ = load_sample()
S = load_structures()
tem = TEMCalculator(voltage=200, beam_direction=(0, 0, 1), camera_length=160)


def pattern(s):
    df = tem.get_pattern(s)
    return {tuple(int(x) for x in row["(hkl)"]): (np.asarray(row["Position"], float), float(row["Intensity (norm)"]), float(row["Interplanar Spacing"]))
            for _, row in df.iterrows() if tuple(row["(hkl)"]) != (0, 0, 0)}


def spots(label, o, i):
    """{hkl: (position, intensity, d)} for the spots both codes select."""
    if label == "matsci-parse":
        out = {tuple(h): (np.asarray(p), I, d) for h, p, I, d in zip(o["hkls"], o["positions"], o["intensities"], o["dSpacings"])}
        # pymatgen's get_pattern takes indices from generate_points(-10, 11): -10..11, lopsided
        return {h: v for h, v in out.items() if all(-10 <= x <= 11 for x in h)}
    return {h: v for h, v in o.items() if 1 / v[2] <= GMAX * (1 - 1e-9)}


def same(a, b):
    if set(a) != set(b):
        return False
    hs = sorted(a)
    if len(hs) < 2:
        return True
    Ia = np.array([a[h][1] for h in hs]); Ib = np.array([b[h][1] for h in hs])
    if np.abs(Ia / Ia.max() - Ib / Ib.max()).max() > 1e-9 or max(abs(a[h][2] - b[h][2]) for h in hs) > 1e-9:
        return False
    X = np.array([a[h][0] for h in hs]); Y = np.array([b[h][0] for h in hs])
    U, _, Vt = np.linalg.svd(X.T @ Y)
    return np.abs(X @ (U @ Vt) - Y).max() <= 1e-9 * np.abs(Y).max()


def compare(label, rec, outputs):
    a = [spots("matsci-parse", r, i) for i, r in enumerate(rec)]
    b = [spots(label, o, i) for i, o in enumerate(outputs)]
    return agreement(files, [same(x, y) for x, y in zip(a, b)]) | {
        "check": "same spots; d, normalized intensity and geometry to 1e-9",
        "spots_compared": int(sum(len(x) for x in a)),
    }


run("electron", {"pymatgen": (pattern, S)}, compare, ["pymatgen"], key=spots, same=same)
