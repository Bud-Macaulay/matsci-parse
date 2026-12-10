# matsci-parse: correctness and performance on MC3D

Generated 2026-12-10 by `generate_report.py` from `results/`; machine: x86_64, Linux. Figures: `../figures/`.

Sample: **34** MC3D (PBEsol v2) structures. matsci-parse 0.18.32 on Node.js v24.16.0; references on Python 3.12.10. Single thread; per structure: warm-up run, then the fastest of two (`common.py`).

## Overview

| Operation | Library | Mean (ms) | p95 | p99 | Relative mean | Agree with matsci-parse |
|---|---|---:|---:|---:|---:|---|
| CIF parsing | matsci-parse | 0.0817 | 0.182 | 0.22 | — | — |
|  | pymatgen | 2.63 | 5.93 | 7.45 | 32× | 34 / 34 |
|  | ASE | 3.84 | 11.5 | 17.9 | 47× | 34 / 34 |
|  | gemmi | 0.022 | 0.0391 | 0.0463 | 0.27× | 34 / 34 |
| CIF writing | matsci-parse | 0.0164 | 0.0316 | 0.0397 | — | — |
|  | pymatgen | 0.395 | 0.791 | 1 | 24× | 34 / 34 |
|  | ASE | 0.305 | 0.455 | 0.53 | 19× | 34 / 34 |
| Neighbour list within 3 Å | matsci-parse | 0.193 | 0.545 | 0.662 | — | — |
|  | pymatgen | 0.468 | 1.21 | 1.57 | 2.4× | 34 / 34 |
|  | ASE | 2.53 | 4.08 | 4.48 | 13× | 34 / 34 |
|  | matscipy | 0.0818 | 0.182 | 0.278 | 0.42× | 34 / 34 |
|  | vesin | 0.0555 | 0.0822 | 0.104 | 0.29× | 34 / 34 |
| Space group (tolerance 1e-3) | matsci-parse | 0.791 | 1.6 | 2.01 | — | — |
|  | spglib | 2.55 | 15.8 | 22.2 | 3.2× | 33 / 34 |
|  | moyopy | 0.319 | 0.592 | 0.816 | 0.4× | 34 / 34 |
| High-symmetry k-path (HPKOT) | matsci-parse | 1 | 1.97 | 2.23 | — | — |
|  | seekpath | 4.51 | 17.3 | 23.6 | 4.5× | 33 / 34 |
| X-ray powder pattern (Cu Kα, 2θ 0–90°) | matsci-parse | 0.658 | 2.37 | 2.48 | — | — |
|  | pymatgen | 19.3 | 62.6 | 78.9 | 29× | 34 / 34 |
|  | xrd-rust | 3.69 | 12.5 | 14.8 | 5.6× | 32 / 34 |
| Neutron powder pattern (λ = 1.54184 Å) | matsci-parse | 0.587 | 2.06 | 2.42 | — | — |
|  | pymatgen | 17.6 | 52.8 | 70.1 | 30× | 31 / 34 |
| Structure matching (structure vs its 2×1×1 supercell) | matsci-parse | 2.89 | 4.76 | 5.28 | — | — |
|  | pymatgen | 2.41 | 4.31 | 5.8 | 0.84× | 34 / 34 |

## CIF parsing

![CIF parsing](../figures/cif_parse.png)

**Compared:** composition, lattice parameters (1e-6), positions (1e-5 Å, periodic).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 0.00278 | 0.0817 | 0.064 | 0.182 | 0.22 | 0.225 | — |
| pymatgen | 2026.10.24 | 0.0896 | 2.63 | 1.91 | 5.93 | 7.45 | 7.49 | 32× |
| ASE | 3.30.0 | 0.13 | 3.84 | 1.93 | 11.5 | 17.9 | 18.3 | 47× |
| gemmi | 0.7.5 | 0.000749 | 0.022 | 0.0184 | 0.0391 | 0.0463 | 0.0466 | 0.27× |

Slowest structures:

- matsci-parse: `mc3d-71393` (62 atoms, 0.225 ms), `mc3d-5080` (64 atoms, 0.21 ms), `mc3d-53480` (40 atoms, 0.167 ms), `mc3d-46001` (40 atoms, 0.155 ms), `mc3d-35874` (40 atoms, 0.145 ms)
- pymatgen: `mc3d-71393` (62 atoms, 7.49 ms), `mc3d-5080` (64 atoms, 7.36 ms), `mc3d-46001` (40 atoms, 5.16 ms), `mc3d-35874` (40 atoms, 5 ms), `mc3d-53480` (40 atoms, 4.96 ms)
- ASE: `mc3d-5080` (64 atoms, 18.3 ms), `mc3d-71393` (62 atoms, 17.2 ms), `mc3d-35874` (40 atoms, 8.38 ms), `mc3d-53480` (40 atoms, 8.33 ms), `mc3d-46001` (40 atoms, 8.2 ms)
- gemmi: `mc3d-5080` (64 atoms, 0.0466 ms), `mc3d-71393` (62 atoms, 0.0459 ms), `mc3d-46001` (40 atoms, 0.0354 ms), `mc3d-35874` (40 atoms, 0.0352 ms), `mc3d-3` (38 atoms, 0.0343 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 34 | 34 | 0 | — | — |
| matsci-parse vs ASE | 34 | 34 | 0 | — | — |
| matsci-parse vs gemmi | 34 | 34 | 0 | — | — |
| pymatgen vs ASE | 34 | 34 | 0 | — | — |
| pymatgen vs gemmi | 34 | 34 | 0 | — | — |
| ASE vs gemmi | 34 | 34 | 0 | — | — |

## CIF writing

![CIF writing](../figures/cif_write.png)

**Compared:** the written file read back by pymatgen: same structure (1e-4).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 0.000557 | 0.0164 | 0.0127 | 0.0316 | 0.0397 | 0.0402 | — |
| pymatgen | 2026.10.24 | 0.0134 | 0.395 | 0.311 | 0.791 | 1 | 1.02 | 24× |
| ASE | 3.30.0 | 0.0104 | 0.305 | 0.275 | 0.455 | 0.53 | 0.534 | 19× |

Slowest structures:

- matsci-parse: `mc3d-5080` (64 atoms, 0.0402 ms), `mc3d-71393` (62 atoms, 0.0388 ms), `mc3d-35874` (40 atoms, 0.0278 ms), `mc3d-46001` (40 atoms, 0.0277 ms), `mc3d-53480` (40 atoms, 0.0275 ms)
- pymatgen: `mc3d-5080` (64 atoms, 1.02 ms), `mc3d-71393` (62 atoms, 0.953 ms), `mc3d-3` (38 atoms, 0.704 ms), `mc3d-53480` (40 atoms, 0.697 ms), `mc3d-35874` (40 atoms, 0.692 ms)
- ASE: `mc3d-5080` (64 atoms, 0.534 ms), `mc3d-71393` (62 atoms, 0.524 ms), `mc3d-35874` (40 atoms, 0.418 ms), `mc3d-3` (38 atoms, 0.409 ms), `mc3d-53480` (40 atoms, 0.405 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 34 | 34 | 0 | — | — |
| matsci-parse vs ASE | 34 | 34 | 0 | — | — |
| pymatgen vs ASE | 34 | 34 | 0 | — | — |

Details, matsci-parse vs pymatgen: check: matsci-parse read-back

## Neighbour list within 3 Å

![Neighbour list within 3 Å](../figures/neighbors.png)

**Compared:** number of ordered pairs (periodic images included).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 0.00657 | 0.193 | 0.145 | 0.545 | 0.662 | 0.683 | — |
| pymatgen | 2026.10.24 | 0.0159 | 0.468 | 0.396 | 1.21 | 1.57 | 1.6 | 2.4× |
| ASE | 3.30.0 | 0.0861 | 2.53 | 2.46 | 4.08 | 4.48 | 4.65 | 13× |
| matscipy | 1.3.1 | 0.00278 | 0.0818 | 0.0663 | 0.182 | 0.278 | 0.291 | 0.42× |
| vesin | 0.7.0 | 0.00189 | 0.0555 | 0.0509 | 0.0822 | 0.104 | 0.105 | 0.29× |

Slowest structures:

- matsci-parse: `mc3d-71393` (62 atoms, 0.683 ms), `mc3d-46001` (40 atoms, 0.618 ms), `mc3d-17877` (28 atoms, 0.505 ms), `mc3d-5080` (64 atoms, 0.474 ms), `mc3d-50973` (18 atoms, 0.415 ms)
- pymatgen: `mc3d-5080` (64 atoms, 1.6 ms), `mc3d-71393` (62 atoms, 1.52 ms), `mc3d-17877` (28 atoms, 1.04 ms), `mc3d-33309` (32 atoms, 0.881 ms), `mc3d-82103` (26 atoms, 0.704 ms)
- ASE: `mc3d-23080` (2 atoms, 4.65 ms), `mc3d-71393` (62 atoms, 4.14 ms), `mc3d-25663` (14 atoms, 4.05 ms), `mc3d-5080` (64 atoms, 4.01 ms), `mc3d-85544` (26 atoms, 3.43 ms)
- matscipy: `mc3d-71393` (62 atoms, 0.291 ms), `mc3d-5080` (64 atoms, 0.252 ms), `mc3d-46001` (40 atoms, 0.145 ms), `mc3d-17877` (28 atoms, 0.145 ms), `mc3d-3` (38 atoms, 0.135 ms)
- vesin: `mc3d-71393` (62 atoms, 0.105 ms), `mc3d-5080` (64 atoms, 0.102 ms), `mc3d-35874` (40 atoms, 0.0713 ms), `mc3d-46001` (40 atoms, 0.0711 ms), `mc3d-3` (38 atoms, 0.0695 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 34 | 34 | 0 | — | — |
| matsci-parse vs ASE | 34 | 34 | 0 | — | — |
| matsci-parse vs matscipy | 34 | 34 | 0 | — | — |
| matsci-parse vs vesin | 34 | 34 | 0 | — | — |
| pymatgen vs ASE | 34 | 34 | 0 | — | — |
| pymatgen vs matscipy | 34 | 34 | 0 | — | — |
| pymatgen vs vesin | 34 | 34 | 0 | — | — |
| ASE vs matscipy | 34 | 34 | 0 | — | — |
| ASE vs vesin | 34 | 34 | 0 | — | — |
| matscipy vs vesin | 34 | 34 | 0 | — | — |

## Space group (tolerance 1e-3)

![Space group (tolerance 1e-3)](../figures/symmetry.png)

**Compared:** space-group number.

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 0.0269 | 0.791 | 0.67 | 1.6 | 2.01 | 2.11 | — |
| spglib | 2.8.0 | 0.0867 | 2.55 | 0.622 | 15.8 | 22.2 | 24.5 | 3.2× |
| moyopy | 0.22.3 | 0.0109 | 0.319 | 0.302 | 0.592 | 0.816 | 0.873 | 0.4× |

Slowest structures:

- matsci-parse: `mc3d-3` (38 atoms, 2.11 ms), `mc3d-25663` (14 atoms, 1.81 ms), `mc3d-7647` (4 atoms, 1.49 ms), `mc3d-48516` (2 atoms, 1.38 ms), `mc3d-23080` (2 atoms, 1.33 ms)
- spglib: `mc3d-7647` (4 atoms, 24.5 ms), `mc3d-23080` (2 atoms, 17.5 ms), `mc3d-25663` (14 atoms, 14.9 ms), `mc3d-58539` (4 atoms, 6.01 ms), `mc3d-48516` (2 atoms, 2.71 ms)
- moyopy: `mc3d-3` (38 atoms, 0.873 ms), `mc3d-5080` (64 atoms, 0.702 ms), `mc3d-25663` (14 atoms, 0.533 ms), `mc3d-12809` (12 atoms, 0.522 ms), `mc3d-71393` (62 atoms, 0.439 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs spglib | 34 | 33 | 1 | — | `mc3d-82103` |
| matsci-parse vs moyopy | 34 | 34 | 0 | — | — |
| spglib vs moyopy | 34 | 33 | 1 | — | `mc3d-82103` |

## High-symmetry k-path (HPKOT)

![High-symmetry k-path (HPKOT)](../figures/kpath.png)

**Compared:** space group, extended Bravais lattice, path, number of explicit k-points.

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 0.0341 | 1 | 0.885 | 1.97 | 2.23 | 2.3 | — |
| seekpath | 2.2.2 | 0.153 | 4.51 | 2.79 | 17.3 | 23.6 | 26 | 4.5× |

Slowest structures:

- matsci-parse: `mc3d-3` (38 atoms, 2.3 ms), `mc3d-25663` (14 atoms, 2.08 ms), `mc3d-7647` (4 atoms, 1.92 ms), `mc3d-23080` (2 atoms, 1.68 ms), `mc3d-48516` (2 atoms, 1.49 ms)
- seekpath: `mc3d-7647` (4 atoms, 26 ms), `mc3d-23080` (2 atoms, 18.7 ms), `mc3d-25663` (14 atoms, 16.6 ms), `mc3d-58539` (4 atoms, 7.69 ms), `mc3d-48516` (2 atoms, 4.54 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs seekpath | 34 | 33 | 1 | — | `mc3d-82103` |

Details, matsci-parse vs seekpath: agree spacegroup: 33

## X-ray powder pattern (Cu Kα, 2θ 0–90°)

![X-ray powder pattern (Cu Kα, 2θ 0–90°)](../figures/xrd.png)

**Compared:** peaks with scaled intensity ≥ 1e-3: same number; positions within 1e-4°, intensities within 0.01 (pairs).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 0.0224 | 0.658 | 0.268 | 2.37 | 2.48 | 2.48 | — |
| pymatgen | 2026.10.24 | 0.657 | 19.3 | 8.39 | 62.6 | 78.9 | 83.2 | 29× |
| xrd-rust | 0.3.5 | 0.126 | 3.69 | 1.45 | 12.5 | 14.8 | 15.2 | 5.6× |

Slowest structures:

- matsci-parse: `mc3d-46001` (40 atoms, 2.48 ms), `mc3d-35874` (40 atoms, 2.47 ms), `mc3d-71393` (62 atoms, 2.32 ms), `mc3d-53480` (40 atoms, 1.86 ms), `mc3d-5080` (64 atoms, 1.72 ms)
- pymatgen: `mc3d-46001` (40 atoms, 83.2 ms), `mc3d-3` (38 atoms, 70.2 ms), `mc3d-35874` (40 atoms, 58.4 ms), `mc3d-71393` (62 atoms, 54.4 ms), `mc3d-28266` (24 atoms, 50.2 ms)
- xrd-rust: `mc3d-71393` (62 atoms, 15.2 ms), `mc3d-35874` (40 atoms, 14.1 ms), `mc3d-28266` (24 atoms, 11.7 ms), `mc3d-5080` (64 atoms, 11.4 ms), `mc3d-46001` (40 atoms, 10.9 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 34 | 34 | 0 | — | — |
| matsci-parse vs xrd-rust | 34 | 32 | 2 | — | `mc3d-3`, `mc3d-46001` |
| pymatgen vs xrd-rust | 34 | 32 | 2 | — | `mc3d-3`, `mc3d-46001` |

Details, matsci-parse vs pymatgen: check: same number of peaks; max two theta diff deg: 7.105427357601002e-14; max intensity diff: 1.2434497875801753e-13; failed matsciparse: —; failed reference: —

Details, matsci-parse vs xrd-rust: check: same number of peaks; max two theta diff deg: 7.105427357601002e-14; max intensity diff: 1.4210854715202004e-13; failed matsciparse: —; failed reference: —

## Neutron powder pattern (λ = 1.54184 Å)

![Neutron powder pattern (λ = 1.54184 Å)](../figures/neutron.png)

**Compared:** as for X-rays; matsci-parse uses complex scattering lengths of absorbing elements, pymatgen their real part.

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 0.02 | 0.587 | 0.217 | 2.06 | 2.42 | 2.58 | — |
| pymatgen | 2026.10.24 | 0.6 | 17.6 | 8.87 | 52.8 | 70.1 | 75.8 | 30× |

Slowest structures:

- matsci-parse: `mc3d-3` (38 atoms, 2.58 ms), `mc3d-71393` (62 atoms, 2.08 ms), `mc3d-46001` (40 atoms, 2.04 ms), `mc3d-35874` (40 atoms, 1.86 ms), `mc3d-28266` (24 atoms, 1.75 ms)
- pymatgen: `mc3d-46001` (40 atoms, 75.8 ms), `mc3d-3` (38 atoms, 58.6 ms), `mc3d-71393` (62 atoms, 49.7 ms), `mc3d-35874` (40 atoms, 49 ms), `mc3d-28266` (24 atoms, 45.2 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 34 | 31 | 3 | — | `mc3d-3`, `mc3d-30795`, `mc3d-33309` |

Details, matsci-parse vs pymatgen: without absorbing elements: {'compared': 31, 'agree': 31, 'max_intensity_diff': 1.2789769243681803e-13}; check: same number of peaks; max two theta diff deg: 7.105427357601002e-14; max intensity diff: 0.06585985082347712; failed matsciparse: —; failed reference: —

## Structure matching (structure vs its 2×1×1 supercell)

![Structure matching (structure vs its 2×1×1 supercell)](../figures/match.png)

**Compared:** match found (expected: always).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 0.0982 | 2.89 | 2.57 | 4.76 | 5.28 | 5.43 | — |
| pymatgen | 2026.10.24 | 0.0821 | 2.41 | 1.98 | 4.31 | 5.8 | 6.04 | 0.84× |

Slowest structures:

- matsci-parse: `mc3d-25663` (14 atoms, 5.43 ms), `mc3d-3` (38 atoms, 4.98 ms), `mc3d-23080` (2 atoms, 4.64 ms), `mc3d-7647` (4 atoms, 4.63 ms), `mc3d-5080` (64 atoms, 3.85 ms)
- pymatgen: `mc3d-71393` (62 atoms, 6.04 ms), `mc3d-5080` (64 atoms, 5.29 ms), `mc3d-3` (38 atoms, 3.77 ms), `mc3d-35874` (40 atoms, 3.76 ms), `mc3d-46001` (40 atoms, 3.67 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 34 | 34 | 0 | — | — |

Details, matsci-parse vs pymatgen: matched matsciparse: 34; matched reference: 34

## Derivative-structure enumeration (bcc)

![enumeration](../figures/enumeration.png)

| Composition | Size | matsci-parse: structures | time (s) | enum.x: structures | time (s) | enum.x + makestr.x: structures | time (s) | pymatgen EnumlibAdaptor: structures | time (s) | pymatgen transformation: structures | time (s) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| bcc A1/2 B1/2 | 2 | 2 | 0.00163 | 2 | 0.01 | 2 | 0.01 | 2 | 0.01 | 2 | 1.45 |
| bcc A1/2 B1/2 | 4 | 5 | 0.0058 | 5 | 0.01 | 5 | 0.02 | 5 | 0.03 | 5 | 1.46 |
| bcc A1/2 B1/2 | 6 | 20 | 0.00564 | 20 | 0.05 | 20 | 0.04 | 20 | 0.06 | 20 | 0.1 |
| bcc A1/2 B1/2 | 8 | 94 | 0.0187 | 94 | 0.12 | 94 | 0.12 | 94 | 0.16 | 94 | 0.36 |
| bcc A1/2 B1/2 | 10 | 263 | 0.0153 | 263 | 0.17 | 263 | 0.2 | 263 | 0.32 | 263 | 0.87 |
| bcc A1/2 B1/2 | 12 | 1,552 | 0.056 | 1,552 | 0.69 | 1,552 | 0.85 | 1,552 | 1.65 | 1,552 | 3.1 |
| bcc A1/2 B1/2 | 14 | 3,610 | 0.0644 | 3,610 | 0.45 | 3,610 | 0.87 | 3,610 | 2.79 | 3,610 | 7.5 |
| bcc A1/2 B1/2 | 16 | 18,425 | 0.433 | 18,425 | 1.5 | 18,425 | 3.61 | 18,425 | 14.9 | 18,425 | 37.2 |
| bcc A1/4 B3/4 | 4 | 7 | 0.00252 | 7 | 0.02 | 7 | 0.01 | 7 | 0.03 | 7 | 0.05 |
| bcc A1/4 B3/4 | 8 | 42 | 0.0125 | 42 | 0.12 | 42 | 0.12 | 42 | 0.17 | 42 | 0.21 |
| bcc A1/4 B3/4 | 12 | 391 | 0.033 | 391 | 0.69 | 391 | 0.7 | 391 | 0.89 | 391 | 1.48 |
| bcc A1/4 B3/4 | 16 | 3,010 | 0.153 | 3,010 | 1.25 | 3,010 | 1.6 | 3,010 | 3.23 | 3,010 | 6.98 |
| bcc A1/4 B3/4 | 20 | 26,199 | 0.563 | 26,199 | 3.17 | 26,199 | 6.56 | 26,199 | 25.6 | 26,199 | 64.2 |
| bcc A1/3 B1/3 C1/3 | 3 | 3 | 0.00109 | 3 | 0 | 3 | 0.01 | 3 | 0.01 | 3 | 0.03 |
| bcc A1/3 B1/3 C1/3 | 6 | 100 | 0.00401 | 100 | 0.04 | 100 | 0.07 | 100 | 0.09 | 100 | 0.24 |
| bcc A1/3 B1/3 C1/3 | 9 | 1,061 | 0.00981 | 1,061 | 0.08 | 1,061 | 0.19 | 1,061 | 0.58 | 1,061 | 1.52 |
| bcc A1/3 B1/3 C1/3 | 12 | 47,126 | 0.177 | 47,126 | 0.85 | 47,126 | 5.7 | 47,126 | 28 | 47,126 | 69.4 |
| bcc A1/3 B1/3 C1/3 | 15 | 675,780 | 2.16 | 675,780 | 2.91 | 675,780 | 85.7 | — | — | — | — |

enumlib agrees with matsci-parse in 70 of 70 runs (≠ marks a different number of structures). recovered from the run's log (times to 10 ms); the run was stopped during bcc A1/3 B1/3 C1/3 size 15

