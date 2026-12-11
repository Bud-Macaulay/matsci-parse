"""LaTeX tables and number macros of the results section, from results/*.json.

Usage: python generate_result_tables.py   (after all generate_result_* scripts)
Writes ../generated/:
  numbers.tex      \\def's read with \\res{<experiment>@<library>@<field>}, e.g.
                   \\res{xrd@pymatgen@speedup}, \\res{kpath@seekpath@agree}
  table_timings.tex     rows: experiment, library, mean, median, p95, p99, max (ms), relative mean
  table_validation.tex  rows: experiment, reference, compared, agree
  table_enumeration.tex rows: composition, size, structures, time (s) of matsci-parse and of enumlib four ways
  table_pairs.tex       rows: experiment, pair of methods, compared, agree
Standard library only.
"""

import json
from pathlib import Path

HERE = Path(__file__).parent
R = HERE / "results"
OUT = HERE.parent / "generated"
OUT.mkdir(exist_ok=True)

EXPERIMENTS = [
    ("cif_parse", "CIF parsing"),
    ("cif_write", "CIF writing"),
    ("neighbors", r"Neighbour list (\SI{3}{\angstrom})"),
    ("symmetry", "Space group"),
    ("kpath", "$k$-path"),
    ("xrd", "X-ray pattern"),
    ("neutron", "Neutron pattern"),
    ("match", "Structure matching"),
    ("rdf", "Radial distribution function"),
    ("pdf", "Pair distribution function"),
    ("electron", "Electron diffraction"),
]
VALIDATION = {
    "cif_parse": "composition, lattice, positions",
    "cif_write": "read-back of the written file",
    "neighbors": "number of pairs",
    "symmetry": "space group",
    "kpath": "path and explicit $k$-points",
    "xrd": "number of peaks",
    "neutron": "number of peaks",
    "match": "match found",
    "rdf": "every bin, total and partial",
    "pdf": "$G(r)$ to $10^{-4}$",
    "electron": "spots, $d$, intensities, geometry",
}


def num(x, digits=3):
    """A number for \\num{}: 3 significant digits."""
    return f"{x:.{digits}g}"


macros, timing_rows, validation_rows = {}, [], []
speedups = []
by_lib = {}
for name, label in EXPERIMENTS:
    r = json.loads((R / f"{name}.json").read_text())
    t = r["timings"]
    base = t["matsci-parse"]["stats"]["mean_ms"]
    first = True
    for lib, v in t.items():
        s = v["stats"]
        rel = s["mean_ms"] / base
        for f in ("mean_ms", "median_ms", "p95_ms", "p99_ms", "max_ms", "total_ms"):
            macros[f"{name}@{lib}@{f[:-3]}"] = num(s[f])
        macros[f"{name}@{lib}@speedup"] = num(rel, 2)
        if lib != "matsci-parse":
            speedups.append(rel)
            by_lib.setdefault(lib, []).append(rel)
        timing_rows.append(
            f"{label if first else ''} & {lib} & \\num{{{num(s['mean_ms'])}}} & \\num{{{num(s['median_ms'])}}} & "
            f"\\num{{{num(s['p95_ms'])}}} & \\num{{{num(s['p99_ms'])}}} & \\num{{{num(s['max_ms'])}}} & "
            + ("---" if lib == "matsci-parse" else f"\\num{{{num(rel, 2)}}}") + r" \\"
        )
        first = False
    timing_rows.append(r"\addlinespace")
    first = True
    for lib, v in r["validation"].items():
        if lib == "pairs":
            continue
        macros[f"{name}@{lib}@agree"] = str(v["agree"])
        macros[f"{name}@{lib}@compared"] = str(v["compared"])
        macros[f"{name}@{lib}@differ"] = str(v["compared"] - v["agree"])
        for k in ("max_two_theta_diff_deg", "max_intensity_diff"):
            if k in v:
                macros[f"{name}@{lib}@{k.replace('_', '')}"] = num(v[k], 2)
        if "without_absorbing_elements" in v:
            w = v["without_absorbing_elements"]
            macros[f"{name}@{lib}@plainagree"] = str(w["agree"])
            macros[f"{name}@{lib}@plaincompared"] = str(w["compared"])
            macros[f"{name}@{lib}@plainmaxintensitydiff"] = num(w["max_intensity_diff"], 2)
        ref = "matsci-parse" if name == "cif_write" else lib
        validation_rows.append(
            f"{label if first else ''} & {ref} & {VALIDATION[name] if first else ''} & \\num{{{v['compared']}}} & \\num{{{v['agree']}}} \\\\"
        )
        first = False
    macros[f"{name}@sample@n"] = str(t["matsci-parse"]["stats"]["n"])

macros["all@speedup@min"] = num(min(speedups), 2)
macros["all@speedup@max"] = num(max(speedups), 2)
for lib, rels in by_lib.items():
    macros[f"lib@{lib}@speedupmin"] = num(min(rels), 2)
    macros[f"lib@{lib}@speedupmax"] = num(max(rels), 2)

enum = json.loads((R / "enumeration-matsciparse.json").read_text())
# enumlib, four ways (generate_result_enumeration.py, needs enum.x on PATH)
ENUM_WAYS = ["enum.x", "enum.x + makestr.x", "pymatgen EnumlibAdaptor", "pymatgen transformation"]
ref_file = R / "enumeration.json"
ref = json.loads(ref_file.read_text()) if ref_file.exists() else {"cases": []}
by = {(c["parent"], c["size"], c["way"]): c for c in ref["cases"]}
enum_rows = []
for c in enum["cases"]:
    cells = [f"\\num{{{num(by[c['parent'], c['size'], w]['ms'] / 1000)}}}" if (c["parent"], c["size"], w) in by else "---"
             for w in ENUM_WAYS]
    counts = {by[c["parent"], c["size"], w]["count"] for w in ENUM_WAYS if (c["parent"], c["size"], w) in by}
    mark = "" if counts <= {c["count"]} else r"$^\\ast$"  # an enumlib way found another number
    enum_rows.append(f"{c['parent'].removeprefix('bcc ')} & {c['size']} & \\num{{{c['count']}}}{mark} & "
                     f"\\num{{{num(c['ms'] / 1000)}}} & " + " & ".join(cells) + r" \\\\")
macros["enum@cases@n"] = str(len(enum["cases"]))
macros["enum@enumlib@agree"] = str(ref.get("agree", 0))
macros["enum@enumlib@compared"] = str(ref.get("compared", 0))
macros["enum@time@max"] = num(max(c["ms"] for c in enum["cases"]) / 1000)
macros["enum@count@max"] = f"{max(c['count'] for c in enum['cases']):,}".replace(",", "\\,")

# agreement between every pair of methods
pair_rows = []
for name, label in EXPERIMENTS + [("enumeration", "Enumeration")]:
    if name == "enumeration":
        continue
    pairs = json.loads((R / f"{name}.json").read_text())["validation"].get("pairs", {})
    first = True
    for pair, v in pairs.items():
        a, b = (x.replace("matsci-parse", "msp") for x in pair.split(" vs "))
        macros[f"{name}@pairs@{a}-{b}"] = str(v["agree"])
        macros[f"{name}@pairsdiffer@{a}-{b}"] = str(v["compared"] - v["agree"])
        pair_rows.append(f"{label if first else ''} & {pair} & \\num{{{v['compared']}}} & \\num{{{v['agree']}}} \\\\")
        first = False

versions = json.loads((R / "xrd.json").read_text())["versions"]
for name, _ in EXPERIMENTS:
    versions |= json.loads((R / f"{name}.json").read_text())["versions"]
js = json.loads((R / "cif_parse-matsciparse.json").read_text())
with open(R / "cif_parse-matsciparse.jsonl") as f:
    js["per_structure"] = [json.loads(line) for line in f]
macros |= {f"version@{k}": v for k, v in versions.items()}
macros["version@matsci-parse"] = js["version"]
macros["version@node"] = js["runtime"].split("v")[-1]
macros["sample@atoms@total"] = str(sum(r["nsites"] for r in js["per_structure"]))
macros["sample@atoms@max"] = str(max(r["nsites"] for r in js["per_structure"]))

(OUT / "numbers.tex").write_text(
    "% Generated by figure-scripts/generate_result_tables.py; do not edit.\n"
    + "".join(f"\\expandafter\\def\\csname r@{k}\\endcsname{{{v}}}\n" for k, v in sorted(macros.items()))
)
(OUT / "table_timings.tex").write_text("\n".join(timing_rows[:-1]) + "\n")
(OUT / "table_validation.tex").write_text("\n".join(validation_rows) + "\n")
(OUT / "table_enumeration.tex").write_text("\n".join(enum_rows) + "\n")
(OUT / "table_pairs.tex").write_text("\n".join(pair_rows) + "\n")
print("wrote", ", ".join(p.name for p in sorted(OUT.glob("*.tex"))))
