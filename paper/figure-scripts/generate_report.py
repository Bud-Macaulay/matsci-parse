"""REPORT.md: correctness/equivalence and performance of every experiment, from results/.

Usage: python generate_report.py   (after the generate_result_* and generate_plot_* scripts)
Writes REPORT.md next to this script. Standard library only.
"""

import json
import platform
from datetime import date
from pathlib import Path

HERE = Path(__file__).parent
R = HERE / "results"

EXPERIMENTS = [
    ("cif_parse", "CIF parsing", "composition, lattice parameters (1e-6), positions (1e-5 Å, periodic)"),
    ("cif_write", "CIF writing", "the written file read back by pymatgen: same structure (1e-4)"),
    ("neighbors", "Neighbour list within 3 Å", "number of ordered pairs (periodic images included)"),
    ("symmetry", "Space group (tolerance 1e-3)", "space-group number"),
    ("kpath", "High-symmetry k-path (HPKOT)", "space group, extended Bravais lattice, path, number of explicit k-points"),
    ("xrd", "X-ray powder pattern (Cu Kα, 2θ 0–90°)", "peaks with scaled intensity ≥ 1e-3: same number; positions within 1e-4°, intensities within 0.01 (pairs)"),
    ("neutron", "Neutron powder pattern (λ = 1.54184 Å)", "as for X-rays; matsci-parse uses complex scattering lengths of absorbing elements, pymatgen their real part"),
    ("match", "Structure matching (structure vs its 2×1×1 supercell)", "match found (expected: always)"),
    ("rdf", "Radial distribution function (r ≤ 6 Å, 120 bins)", "every bin of the total and partial g(r), 1e-9; ASE runs on the smallest supercell it accepts (2 rmax thick)"),
    ("pdf", "Pair distribution function (X-ray, 0–10 Å, U_iso 0.005 Å²)", "max |dG| / max |G| ≤ 1e-4 against diffpy (electron-count weights)"),
    ("electron", "Electron diffraction ([001], 200 kV, |g| ≤ 1 Å⁻¹)", "the spots both codes select: same set, d, normalized intensity and geometry to 1e-9"),
]
SHOW = 10  # differing / slowest structures listed per entry


def ms(x):
    return f"{x:.3g}"


def files(lst):
    if not lst:
        return "—"
    more = f" … (+{len(lst) - SHOW})" if len(lst) > SHOW else ""
    return ", ".join(f"`{f.removesuffix('_pbesol-v2.cif')}`" for f in lst[:SHOW]) + more


out = [f"# matsci-parse: correctness and performance on MC3D\n",
       f"Generated {date.today()} by `generate_report.py` from `results/`; machine: {platform.processor() or platform.machine()}, "
       f"{platform.system()}. Figures: `../figures/`.\n"]

first = json.loads((R / "cif_parse.json").read_text())
js = json.loads((R / "cif_parse-matsciparse.json").read_text())
v = first["versions"]
out.append(f"Sample: **{first['timings']['matsci-parse']['stats']['n']:,}** MC3D (PBEsol v2) structures. "
           f"matsci-parse {js['version']} on {js['runtime']}; references on Python {v.get('python')}. "
           "Single thread; per structure: warm-up run, then the fastest of two (`common.py`).\n")

# overview
out.append("## Overview\n")
out.append("| Operation | Library | Mean (ms) | p95 | p99 | Relative mean | Agree with matsci-parse |")
out.append("|---|---|---:|---:|---:|---:|---|")
for name, title, _ in EXPERIMENTS:
    r = json.loads((R / f"{name}.json").read_text())
    base = r["timings"]["matsci-parse"]["stats"]["mean_ms"]
    first_row = True
    for lib, t in r["timings"].items():
        s = t["stats"]
        pair = r["validation"].get("pairs", {}).get(f"matsci-parse vs {lib}")
        agree = "—" if lib == "matsci-parse" or not pair else f"{pair['agree']:,} / {pair['compared']:,}"
        out.append(f"| {title if first_row else ''} | {lib} | {ms(s['mean_ms'])} | {ms(s['p95_ms'])} | {ms(s['p99_ms'])} | "
                   f"{'—' if lib == 'matsci-parse' else f'{s['mean_ms'] / base:.2g}×'} | {agree} |")
        first_row = False
out.append("")

for name, title, criterion in EXPERIMENTS:
    r = json.loads((R / f"{name}.json").read_text())
    out.append(f"## {title}\n")
    out.append(f"![{title}](../figures/{name}.png)\n")
    out.append(f"**Compared:** {criterion}.\n")
    out.append("### Performance\n")
    out.append("| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |")
    out.append("|---|---|---:|---:|---:|---:|---:|---:|---:|")
    base = r["timings"]["matsci-parse"]["stats"]["mean_ms"]
    vers = r.get("versions", {}) | {"matsci-parse": js["version"]}
    for lib, t in r["timings"].items():
        s = t["stats"]
        ver = vers.get(lib.lower(), vers.get(lib, ""))
        out.append(f"| {lib} | {ver} | {s['total_ms'] / 1000:.3g} | {ms(s['mean_ms'])} | {ms(s['median_ms'])} | "
                   f"{ms(s['p95_ms'])} | {ms(s['p99_ms'])} | {ms(s['max_ms'])} | "
                   f"{'—' if lib == 'matsci-parse' else f'{s['mean_ms'] / base:.2g}×'} |")
    out.append("\nSlowest structures:\n")
    for lib, t in r["timings"].items():
        slow = ", ".join(f"`{x['file'].removesuffix('_pbesol-v2.cif')}` ({x['nsites']} atoms, {ms(x['ms'])} ms)"
                         for x in t["stats"]["slowest"][:5])
        out.append(f"- {lib}: {slow}")
    out.append("\n### Correctness and equivalence\n")
    pairs = r["validation"].get("pairs", {})
    if pairs:
        out.append("| Methods | Compared | Agree | Differ | Failed | Differing structures |")
        out.append("|---|---:|---:|---:|---|---|")
        for pair, p in pairs.items():
            failed = ", ".join(f"{k} {n}" for k, n in p.get("failed", {}).items() if n) or "—"
            out.append(f"| {pair} | {p['compared']:,} | {p['agree']:,} | {p['compared'] - p['agree']:,} | {failed} | {files(p['differ'])} |")
    for lib, d in r["validation"].items():
        if lib == "pairs":
            continue
        extra = {k: x for k, x in d.items() if k not in ("compared", "agree", "differ")}
        if extra:
            out.append(f"\nDetails, matsci-parse vs {lib}: " + "; ".join(
                f"{k.replace('_', ' ')}: {x if not isinstance(x, list) else files(x)}" for k, x in extra.items()))
    out.append("")

# enumeration
out.append("## Derivative-structure enumeration (bcc)\n")
out.append("![enumeration](../figures/enumeration.png)\n")
m = json.loads((R / "enumeration-matsciparse.json").read_text())
ref_file = R / "enumeration.json"
ref = json.loads(ref_file.read_text()) if ref_file.exists() else {"cases": []}
ways = list(dict.fromkeys(c["way"] for c in ref["cases"]))
by = {(c["parent"], c["size"], c["way"]): c for c in ref["cases"]}
out.append("| Composition | Size | matsci-parse: structures | time (s) | " + " | ".join(f"{w}: structures | time (s)" for w in ways) + " |")
out.append("|---|---:|---:|---:|" + "---:|---:|" * len(ways))
for c in m["cases"]:
    cells = []
    for w in ways:
        e = by.get((c["parent"], c["size"], w))
        cells += [f"{e['count']:,}{'' if e['agree'] else ' ≠'}", f"{e['ms'] / 1000:.3g}"] if e else ["—", "—"]
    out.append(f"| {c['parent']} | {c['size']} | {c['count']:,} | {c['ms'] / 1000:.3g} | " + " | ".join(cells) + " |")
if ref["cases"]:
    out.append(f"\nenumlib agrees with matsci-parse in {ref['agree']} of {ref['compared']} runs "
               f"(≠ marks a different number of structures). {ref.get('note', '')}\n")

(HERE / "REPORT.md").write_text("\n".join(out) + "\n")
print("wrote", HERE / "REPORT.md")
