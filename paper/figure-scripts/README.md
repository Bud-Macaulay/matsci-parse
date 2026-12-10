# Figure scripts

The results section of the paper is produced by these scripts: validation of
matsci-parse against reference implementations, and timings, on a sample of the
MC3D database.

## Data

MC3D (PBEsol v2) CIFs, from https://mc3d.materialscloud.org. The sample is every 33rd structure by MC3D
id: 1005 of 33 142 (`results/sample.txt`).

## Running

Needs Node.js (≥ 20) and [uv](https://docs.astral.sh/uv/). Each Python script
declares its pinned dependencies inline, so `uv run` builds the environment.

```sh
sh run_all.sh /path/to/mc3d-pbesol-v2-cifs
```

`run_all.sh` runs the experiments one after the other: never run them in
parallel, the timings would disturb each other.

## Experiments

For every experiment `<name>`:

| script | does |
|---|---|
| `generate_result_<name>.mjs` | matsci-parse (published package, pinned in `package.json`): per-structure time and output → `results/<name>-matsciparse.json` |
| `generate_result_<name>.py` | the references on the same structures, per-structure time, comparison with matsci-parse → `results/<name>.json` |
| `generate_plot_<name>.py` | `../figures/<name>.pdf` |

| `<name>` | operation | references | compared |
|---|---|---|---|
| `cif_parse` | read CIF | pymatgen, ASE, gemmi | composition, lattice, positions (with pymatgen) |
| `cif_write` | write CIF | pymatgen, ASE | matsci-parse's read-back |
| `neighbors` | neighbour list, 3 Å | pymatgen, ASE, matscipy, vesin | number of pairs |
| `symmetry` | space group (moyo, WASM) | spglib, moyopy | space group |
| `kpath` | HPKOT k-path | SeeK-path | space group, Bravais lattice, path, k-points |
| `xrd` | X-ray powder pattern | pymatgen, xrd-rust | peaks: count, 2θ, intensity |
| `neutron` | neutron powder pattern | pymatgen | peaks: count, 2θ, intensity |
| `match` | structure vs its 2×1×1 supercell | pymatgen StructureMatcher | match |
| `enumeration` | derivative structures | enumlib (counts) | number of structures |

`generate_result_tables.py` writes the LaTeX tables and numbers of the paper
(`../generated/`); `generate_plot_summary.py` the overview figure.

The Python references read the structures as parsed by matsci-parse
(`results/structures.jsonl`), so that the algorithm comparisons are not mixed up
with parser differences, which `cif_parse` compares on its own.

## Timing

Single thread. A warm-up pass over all structures (which also records the
outputs), then two timed passes; the time of a structure is its fastest run.
Reading the files and building the input structures are not timed. Every
result file has the per-structure times and their summary: total, mean,
median, p95, p99, maximum and the ten slowest structures.
