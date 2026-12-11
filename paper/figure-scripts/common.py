"""Shared helpers of the generate_result_*.py scripts (Python reference side).

Timing as in common.mjs: a warm-up pass over all structures (which also
records the outputs), then REPEATS timed passes; the time of a structure is
its fastest run. stats() gives the summaries (total, mean, median, p95, p99,
slowest) of both sides, written to results/<name>.json.
"""

import json
import sys
import time
import warnings
from importlib.metadata import version
from pathlib import Path

import numpy as np

warnings.filterwarnings("ignore")
REPEATS = 2
RESULTS = Path(__file__).with_name("results")


def load_sample():
    """File names and CIF texts of the sample. The CIF directory is the first argument."""
    if len(sys.argv) < 2:
        sys.exit("usage: uv run <script> <directory with the MC3D CIFs>")
    files = (RESULTS / "sample.txt").read_text().split()
    return files, [(Path(sys.argv[1]) / f).read_text() for f in files]


def time_each(items, fn):
    """Per-item fastest time (ms) of fn(item), and the outputs of the warm-up pass."""
    outputs = []
    for x in items:
        try:
            outputs.append(fn(x))
        except Exception as e:  # noqa: BLE001 - a failure is a result too
            outputs.append({"error": str(e)})
    ms = [float("inf")] * len(items)
    for _ in range(REPEATS):
        for i, x in enumerate(items):
            t = time.perf_counter()
            try:
                fn(x)
            except Exception:  # noqa: BLE001
                pass
            ms[i] = min(ms[i], 1000 * (time.perf_counter() - t))
    return ms, outputs


def read_jsonl(path):
    with open(path) as f:
        return [json.loads(line) for line in f]


def load_matsciparse(name):
    """matsci-parse's summary, with its per-structure records (JSON Lines) as "per_structure"."""
    js = json.loads((RESULTS / f"{name}-matsciparse.json").read_text())
    js["per_structure"] = read_jsonl(RESULTS / f"{name}-matsciparse.jsonl")
    return js


def stats(ms, files, nsites, slowest=10):
    """Summary of per-structure times: total, mean, median, p95, p99, max, slowest cases."""
    a = np.asarray(ms, dtype=float)
    order = np.argsort(a)[::-1][:slowest]
    return {
        "n": int(a.size),
        "total_ms": float(a.sum()),
        "mean_ms": float(a.mean()),
        "median_ms": float(np.median(a)),
        "p95_ms": float(np.percentile(a, 95)),
        "p99_ms": float(np.percentile(a, 99)),
        "max_ms": float(a.max()),
        "slowest": [{"file": files[i], "nsites": nsites[i], "ms": float(a[i])} for i in order],
    }


def versions(*packages):
    return {p: version(p) for p in packages} | {"python": sys.version.split()[0]}


def write(name, timings, validation, **extra):
    """results/<name>.json: per-library summaries, per-structure times, validation."""

    def plain(o):
        if isinstance(o, np.generic):
            return o.item()
        if isinstance(o, np.ndarray):
            return o.tolist()
        raise TypeError(type(o))

    out = {"timings": timings, "validation": validation, **extra}
    (RESULTS / f"{name}.json").write_text(json.dumps(out, indent=1, default=plain))
    for lib, t in timings.items():
        s = t["stats"]
        print(f"{name} {lib:>14}: mean {s['mean_ms']:8.3f} ms  p95 {s['p95_ms']:8.3f}  p99 {s['p99_ms']:8.3f}  max {s['max_ms']:8.2f}")
    for lib, v in validation.items():
        if lib == "pairs":
            for pair, w in v.items():
                print(f"{name} {pair}: {w['agree']}/{w['compared']} agree, failed {w['failed']}", "differ:", w["differ"][:3])
            continue
        print(f"{name} vs {lib}:", {k: x for k, x in v.items() if k != "differ"}, "differ:", v.get("differ", [])[:5])


def summary(name, ms_by_lib, files, nsites, meta):
    """Timings entry per library: stats, versions, per-structure times."""
    return {
        lib: {"stats": stats(ms, files, nsites), "per_structure_ms": list(ms), **meta.get(lib, {})}
        for lib, ms in ms_by_lib.items()
    }


def load_structures():
    """The structures as parsed by matsci-parse (results/structures.jsonl), as pymatgen Structures."""
    from pymatgen.core import Structure

    return [Structure.from_dict(d) for d in read_jsonl(RESULTS / "structures.jsonl")]


def to_ase(s):
    from ase import Atoms

    return Atoms(numbers=[sp.Z for sp in s.species], cell=s.lattice.matrix, scaled_positions=s.frac_coords, pbc=True)


def agreement(files, same):
    """Count of structures where same[i] holds, and the files where it does not."""
    differ = [f for f, ok in zip(files, same) if not ok]
    return {"compared": len(files), "agree": len(files) - len(differ), "differ": differ}


def pairwise(files, outputs_by, key, same):
    """Agreement of every pair of methods, structure by structure (failures disagree)."""
    keys = {}
    for lab, outs in outputs_by.items():
        ks = []
        for i, o in enumerate(outs):
            try:
                ks.append(None if isinstance(o, dict) and "error" in o else key(lab, o, i))
            except Exception:  # noqa: BLE001 - an output that cannot be compared is a failure
                ks.append(None)
        keys[lab] = ks
    labs = list(keys)
    out = {}
    for x in range(len(labs)):
        for y in range(x + 1, len(labs)):
            a, b = labs[x], labs[y]
            ok = [ka is not None and kb is not None and bool(same(ka, kb)) for ka, kb in zip(keys[a], keys[b])]
            out[f"{a} vs {b}"] = agreement(files, ok) | {
                "failed": {a: sum(k is None for k in keys[a]), b: sum(k is None for k in keys[b])}}
    return out


def run(name, refs, compare, packages, key=None, same=None, **extra):
    """Time each reference, compare its outputs with matsci-parse's, write results/<name>.json.

    refs: {label: (callable on one structure, list of inputs)}; compare(label, js
    per-structure records, ref outputs) -> validation dict (or None).
    key(label, output, i) -> a comparable form of one output of any method
    (matsci-parse's is its per-structure record), None for a failure; same(a, b)
    compares two keys (default ==). With key, every pair of methods is compared:
    validation["pairs"]["A vs B"].
    """
    js = load_matsciparse(name)
    rec = js["per_structure"]
    files = [r["file"] for r in rec]
    nsites = [r["nsites"] for r in rec]
    ms_by = {"matsci-parse": [r["ms"] for r in rec]}
    meta = {"matsci-parse": {"version": js["version"], "runtime": js["runtime"], "build": js.get("build")}}
    validation = {}
    outputs_by = {"matsci-parse": rec}
    for label, (fn, inputs) in refs.items():
        ms, outputs = time_each(inputs, fn)
        ms_by[label] = ms
        outputs_by[label] = outputs
        v = compare(label, rec, outputs)
        if v is not None:
            validation[label] = v
    if key is not None:
        validation["pairs"] = pairwise(files, outputs_by, key, same or (lambda a, b: a == b))
    meta |= {lab: {} for lab in refs}
    timings = summary(name, ms_by, files, nsites, meta)
    write(name, timings, validation, versions=versions(*packages), matsciparse=js | {"per_structure": None}, **extra)
