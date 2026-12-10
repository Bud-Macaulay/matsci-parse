# /// script
# requires-python = "==3.12.*"
# dependencies = ["numpy==2.5.5", "pymatgen==2026.10.24", "pymatgen-core==2026.12.3"]
# ///
"""Derivative-structure enumeration with enumlib on the cases of
generate_result_enumeration.mjs: number of structures and run time, four ways.

  enum.x                     the raw enumeration (enumlib's own output file)
  enum.x + makestr.x         raw, also writing every structure (as POSCAR files)
  pymatgen EnumlibAdaptor    enum.x and makestr.x through pymatgen, structures as pymatgen Structures
  pymatgen transformation    EnumerateStructureTransformation, the usual way to call enumlib from pymatgen

matsci-parse returns Structures, so the last three are its counterparts.
enum.x's input is written by pymatgen (EnumlibAdaptor), untimed, for every way.

Usage: uv run generate_result_enumeration.py
Needs enumlib's enum.x and makestr.x on PATH. Build (https://github.com/msg-byu/enumlib,
with its symlib submodule), optimised:
    cd symlib/src && make F90=gfortran DEBUG=false
    cd ../../src && make F90=gfortran DEBUG=false && make F90=gfortran DEBUG=false enum.x makestr.x
Writes results/enumeration.json. Timing: a warm-up run, then the fastest of two
(a single run when the warm-up took over 10 s). A way whose run takes over
LIMIT_S skips the larger sizes of that series.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import warnings
from contextlib import contextmanager
from importlib.metadata import version
from pathlib import Path

from pymatgen.command_line.enumlib_caller import EnumlibAdaptor
from pymatgen.core import Lattice, Structure
from pymatgen.transformations.advanced_transformations import EnumerateStructureTransformation

warnings.filterwarnings("ignore")
R = Path(__file__).with_name("results")
REPEATS = 2
LIMIT_S = 600

ENUM, MAKESTR = shutil.which("enum.x"), shutil.which("makestr.x")
if not (ENUM and MAKESTR):
    sys.exit("enum.x and makestr.x must be on PATH (see the docstring)")


@contextmanager
def scratch():
    """enumlib reads and writes files in the working directory."""
    cwd, tmp = os.getcwd(), tempfile.mkdtemp()
    os.chdir(tmp)
    try:
        yield
    finally:
        os.chdir(cwd)
        shutil.rmtree(tmp)


def structures_in_output():
    """Number of structures in enum.x's struct_enum.out (one line each after the 'start' line)."""
    lines = Path("struct_enum.out").read_text().splitlines()
    start = next(i for i, line in enumerate(lines) if line.strip().startswith("start"))
    return sum(1 for line in lines[start + 1:] if line.strip())


def raw(parent, size, with_structures):
    with scratch():
        EnumlibAdaptor(parent, min_cell_size=size, max_cell_size=size)._gen_input_file()  # untimed
        t = time.perf_counter()
        subprocess.run([ENUM], check=True, stdout=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
        n = structures_in_output()
        if with_structures:
            subprocess.run([MAKESTR, "struct_enum.out", "0", str(n - 1)], check=True,
                           stdout=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
            n = len(list(Path().glob("vasp.*")))
        return n, time.perf_counter() - t


def adaptor(parent, size):
    with scratch():
        a = EnumlibAdaptor(parent, min_cell_size=size, max_cell_size=size)
        a._gen_input_file()  # untimed
        t = time.perf_counter()
        n = len(a._get_structures(a._run_multienum()))
        return n, time.perf_counter() - t


def transformation(parent, size):
    with scratch():
        t = time.perf_counter()
        out = EnumerateStructureTransformation(min_cell_size=size, max_cell_size=size, sort_criteria="nsites") \
            .apply_transformation(parent, return_ranked_list=10**8)
        return len(out), time.perf_counter() - t


WAYS = {
    "enum.x": lambda p, n: raw(p, n, False),
    "enum.x + makestr.x": lambda p, n: raw(p, n, True),
    "pymatgen EnumlibAdaptor": adaptor,
    "pymatgen transformation": transformation,
}


def timed(fn, parent, size):
    count, s = fn(parent, size)  # warm-up
    for _ in range(REPEATS if s < 10 else 1):
        s = min(s, fn(parent, size)[1])
    return count, 1000 * s


js = json.loads((R / "enumeration-matsciparse.json").read_text())
out, stopped = [], set()
for c in js["cases"]:
    p = js["parents"][c["parent"]]
    parent = Structure(Lattice(p["lattice"]), [p["occupancy"]], [[0, 0, 0]])
    for way, fn in WAYS.items():
        if (c["parent"], way) in stopped:
            continue
        count, ms = timed(fn, parent, c["size"])
        out.append({"parent": c["parent"], "size": c["size"], "way": way, "count": count, "ms": ms,
                    "agree": count == c["count"]})
        print(f"{c['parent']:<20} size {c['size']:2d} {way:<24}: {count:7d} structures "
              f"(matsci-parse {c['count']}), {ms / 1000:8.2f} s", flush=True)
        if ms / 1000 > LIMIT_S:
            stopped.add((c["parent"], way))
        # written after every case, so that a stopped run keeps what it measured
        (R / "enumeration.json").write_text(json.dumps({
            "library": "enumlib", "pymatgen": version("pymatgen"), "repeats": REPEATS, "limit_s": LIMIT_S,
            "cases": out, "agree": sum(c["agree"] for c in out), "compared": len(out),
        }, indent=1))
