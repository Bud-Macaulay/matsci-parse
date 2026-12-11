# matsci-parse: correctness and performance on MC3D

Generated 2026-12-10 by `generate_report.py` from `results/`; machine: x86_64, Linux. Figures: `../figures/`.

Sample: **33,142** MC3D (PBEsol v2) structures. matsci-parse 0.18.32 on Node.js v24.16.0; references on Python 3.12.10. Single thread; per structure: warm-up run, then the fastest of two (`common.py`).

## Overview

| Operation | Library | Mean (ms) | p95 | p99 | Relative mean | Agree with matsci-parse |
|---|---|---:|---:|---:|---:|---|
| CIF parsing | matsci-parse | 0.0604 | 0.141 | 0.163 | — | — |
|  | pymatgen | 3.02 | 6.88 | 7.7 | 50× | 32,695 / 33,142 |
|  | ASE | 4.44 | 14.3 | 18.3 | 73× | 33,138 / 33,142 |
|  | gemmi | 0.0253 | 0.0464 | 0.0522 | 0.42× | 33,138 / 33,142 |
| CIF writing | matsci-parse | 0.0108 | 0.0237 | 0.0275 | — | — |
|  | pymatgen | 0.431 | 0.897 | 1.02 | 40× | 33,142 / 33,142 |
|  | ASE | 0.322 | 0.496 | 0.541 | 30× | 33,142 / 33,142 |
| Neighbour list within 3 Å | matsci-parse | 0.0963 | 0.234 | 0.338 | — | — |
|  | pymatgen | 0.521 | 1.34 | 1.8 | 5.4× | 33,142 / 33,142 |
|  | ASE | 2.73 | 5.07 | 9 | 28× | 33,142 / 33,142 |
|  | matscipy | 0.0974 | 0.253 | 0.459 | 1× | 33,142 / 33,142 |
|  | vesin | 0.0599 | 0.0941 | 0.122 | 0.62× | 33,142 / 33,142 |
| Space group (tolerance 1e-3) | matsci-parse | 0.685 | 1.38 | 2.23 | — | — |
|  | spglib | 2.33 | 16 | 28.5 | 3.4× | 33,010 / 33,142 |
|  | moyopy | 0.305 | 0.61 | 0.996 | 0.45× | 33,140 / 33,142 |
| High-symmetry k-path (HPKOT) | matsci-parse | 0.887 | 1.55 | 2.43 | — | — |
|  | seekpath | 4.34 | 18 | 30.1 | 4.9× | 33,005 / 33,142 |
| X-ray powder pattern (Cu Kα, 2θ 0–90°) | matsci-parse | 0.561 | 1.66 | 2.51 | — | — |
|  | pymatgen | 24 | 66.1 | 110 | 43× | 32,826 / 33,142 |
|  | xrd-rust | 5.21 | 17.4 | 29.4 | 9.3× | 28,948 / 33,142 |
| Neutron powder pattern (λ = 1.54184 Å) | matsci-parse | 0.435 | 1.33 | 2.17 | — | — |
|  | pymatgen | 22.8 | 62.2 | 107 | 52× | 30,085 / 33,142 |
| Structure matching (structure vs its 2×1×1 supercell) | matsci-parse | 3.05 | 5.16 | 6.96 | — | — |
|  | pymatgen | 9.86 | 18 | 24.1 | 3.2× | 33,119 / 33,142 |

## CIF parsing

![CIF parsing](../figures/cif_parse.png)

**Compared:** composition, lattice parameters (1e-6), positions (1e-5 Å, periodic).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 2 | 0.0604 | 0.05 | 0.141 | 0.163 | 0.302 | — |
| pymatgen | 2026.10.24 | 99.9 | 3.02 | 2.55 | 6.88 | 7.7 | 15.3 | 50× |
| ASE | 3.30.0 | 147 | 4.44 | 2.73 | 14.3 | 18.3 | 28.6 | 73× |
| gemmi | 0.7.5 | 0.839 | 0.0253 | 0.023 | 0.0464 | 0.0522 | 0.0675 | 0.42× |

Slowest structures:

- matsci-parse: `mc3d-47655` (80 atoms, 0.302 ms), `mc3d-45489` (56 atoms, 0.242 ms), `mc3d-54926` (80 atoms, 0.236 ms), `mc3d-44594` (80 atoms, 0.235 ms), `mc3d-67630` (28 atoms, 0.228 ms)
- pymatgen: `mc3d-26114` (48 atoms, 15.3 ms), `mc3d-22765` (80 atoms, 9.64 ms), `mc3d-40787` (80 atoms, 9.6 ms), `mc3d-58467` (80 atoms, 9.52 ms), `mc3d-69224` (80 atoms, 9.5 ms)
- ASE: `mc3d-5887` (80 atoms, 28.6 ms), `mc3d-17200` (80 atoms, 27.7 ms), `mc3d-10549` (80 atoms, 27.6 ms), `mc3d-13678` (80 atoms, 27.3 ms), `mc3d-13718` (80 atoms, 27.3 ms)
- gemmi: `mc3d-10992` (80 atoms, 0.0675 ms), `mc3d-58793` (80 atoms, 0.0644 ms), `mc3d-58467` (80 atoms, 0.0638 ms), `mc3d-65046` (80 atoms, 0.0635 ms), `mc3d-32778` (80 atoms, 0.0631 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 33,142 | 32,695 | 447 | — | `mc3d-51`, `mc3d-98`, `mc3d-124`, `mc3d-186`, `mc3d-668`, `mc3d-825`, `mc3d-858`, `mc3d-1104`, `mc3d-1223`, `mc3d-1557` … (+437) |
| matsci-parse vs ASE | 33,142 | 33,138 | 4 | — | `mc3d-17762`, `mc3d-49315`, `mc3d-54190`, `mc3d-76677` |
| matsci-parse vs gemmi | 33,142 | 33,138 | 4 | — | `mc3d-17762`, `mc3d-49315`, `mc3d-54190`, `mc3d-76677` |
| pymatgen vs ASE | 33,142 | 32,698 | 444 | — | `mc3d-51`, `mc3d-98`, `mc3d-124`, `mc3d-186`, `mc3d-668`, `mc3d-825`, `mc3d-858`, `mc3d-1104`, `mc3d-1223`, `mc3d-1557` … (+434) |
| pymatgen vs gemmi | 33,142 | 32,698 | 444 | — | `mc3d-51`, `mc3d-98`, `mc3d-124`, `mc3d-186`, `mc3d-668`, `mc3d-825`, `mc3d-858`, `mc3d-1104`, `mc3d-1223`, `mc3d-1557` … (+434) |
| ASE vs gemmi | 33,142 | 33,142 | 0 | — | — |

## CIF writing

![CIF writing](../figures/cif_write.png)

**Compared:** the written file read back by pymatgen: same structure (1e-4).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 0.358 | 0.0108 | 0.00932 | 0.0237 | 0.0275 | 0.058 | — |
| pymatgen | 2026.10.24 | 14.3 | 0.431 | 0.378 | 0.897 | 1.02 | 1.6 | 40× |
| ASE | 3.30.0 | 10.7 | 0.322 | 0.301 | 0.496 | 0.541 | 0.64 | 30× |

Slowest structures:

- matsci-parse: `mc3d-1436` (68 atoms, 0.058 ms), `mc3d-1425` (64 atoms, 0.0562 ms), `mc3d-1666` (56 atoms, 0.0535 ms), `mc3d-21489` (55 atoms, 0.0501 ms), `mc3d-1424` (54 atoms, 0.0497 ms)
- pymatgen: `mc3d-60524` (60 atoms, 1.6 ms), `mc3d-77928` (44 atoms, 1.54 ms), `mc3d-60415` (56 atoms, 1.42 ms), `mc3d-60482` (56 atoms, 1.4 ms), `mc3d-77989` (60 atoms, 1.4 ms)
- ASE: `mc3d-42872` (80 atoms, 0.64 ms), `mc3d-76003` (80 atoms, 0.633 ms), `mc3d-10992` (80 atoms, 0.631 ms), `mc3d-55839` (80 atoms, 0.631 ms), `mc3d-77804` (80 atoms, 0.629 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 33,142 | 33,142 | 0 | — | — |
| matsci-parse vs ASE | 33,142 | 33,142 | 0 | — | — |
| pymatgen vs ASE | 33,142 | 33,142 | 0 | — | — |

Details, matsci-parse vs pymatgen: check: matsci-parse read-back

## Neighbour list within 3 Å

![Neighbour list within 3 Å](../figures/neighbors.png)

**Compared:** number of ordered pairs (periodic images included).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 3.19 | 0.0963 | 0.0776 | 0.234 | 0.338 | 1.81 | — |
| pymatgen | 2026.10.24 | 17.3 | 0.521 | 0.388 | 1.34 | 1.8 | 3.15 | 5.4× |
| ASE | 3.30.0 | 90.5 | 2.73 | 2.32 | 5.07 | 9 | 80.7 | 28× |
| matscipy | 1.3.1 | 3.23 | 0.0974 | 0.0737 | 0.253 | 0.459 | 2.86 | 1× |
| vesin | 0.7.0 | 1.98 | 0.0599 | 0.0556 | 0.0941 | 0.122 | 0.222 | 0.62× |

Slowest structures:

- matsci-parse: `mc3d-49210` (34 atoms, 1.81 ms), `mc3d-50968` (30 atoms, 1.45 ms), `mc3d-51704` (30 atoms, 1.4 ms), `mc3d-7000` (60 atoms, 1.21 ms), `mc3d-7696` (58 atoms, 1.15 ms)
- pymatgen: `mc3d-71040` (80 atoms, 3.15 ms), `mc3d-16002` (80 atoms, 3.04 ms), `mc3d-66679` (80 atoms, 2.99 ms), `mc3d-33261` (80 atoms, 2.78 ms), `mc3d-3669` (80 atoms, 2.77 ms)
- ASE: `mc3d-49210` (34 atoms, 80.7 ms), `mc3d-51704` (30 atoms, 63 ms), `mc3d-50968` (30 atoms, 62.4 ms), `mc3d-7000` (60 atoms, 48.7 ms), `mc3d-4403` (26 atoms, 46.7 ms)
- matscipy: `mc3d-49210` (34 atoms, 2.86 ms), `mc3d-51704` (30 atoms, 2.26 ms), `mc3d-50968` (30 atoms, 2.25 ms), `mc3d-7000` (60 atoms, 1.94 ms), `mc3d-7696` (58 atoms, 1.83 ms)
- vesin: `mc3d-64235` (56 atoms, 0.222 ms), `mc3d-78451` (54 atoms, 0.219 ms), `mc3d-49210` (34 atoms, 0.213 ms), `mc3d-40686` (55 atoms, 0.209 ms), `mc3d-43575` (66 atoms, 0.206 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 33,142 | 33,142 | 0 | — | — |
| matsci-parse vs ASE | 33,142 | 33,142 | 0 | — | — |
| matsci-parse vs matscipy | 33,142 | 33,142 | 0 | — | — |
| matsci-parse vs vesin | 33,142 | 33,142 | 0 | — | — |
| pymatgen vs ASE | 33,142 | 33,142 | 0 | — | — |
| pymatgen vs matscipy | 33,142 | 33,142 | 0 | — | — |
| pymatgen vs vesin | 33,142 | 33,142 | 0 | — | — |
| ASE vs matscipy | 33,142 | 33,142 | 0 | — | — |
| ASE vs vesin | 33,142 | 33,142 | 0 | — | — |
| matscipy vs vesin | 33,142 | 33,142 | 0 | — | — |

## Space group (tolerance 1e-3)

![Space group (tolerance 1e-3)](../figures/symmetry.png)

**Compared:** space-group number.

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 22.7 | 0.685 | 0.591 | 1.38 | 2.23 | 3.18 | — |
| spglib | 2.8.0 | 77.1 | 2.33 | 0.655 | 16 | 28.5 | 42.2 | 3.4× |
| moyopy | 0.22.3 | 10.1 | 0.305 | 0.262 | 0.61 | 0.996 | 1.55 | 0.45× |

Slowest structures:

- matsci-parse: `mc3d-76057` (66 atoms, 3.18 ms), `mc3d-43215` (80 atoms, 3.13 ms), `mc3d-50685` (80 atoms, 3.09 ms), `mc3d-76558` (41 atoms, 3.07 ms), `mc3d-58793` (80 atoms, 3.06 ms)
- spglib: `mc3d-76580` (32 atoms, 42.2 ms), `mc3d-36947` (4 atoms, 40.6 ms), `mc3d-76057` (66 atoms, 39.2 ms), `mc3d-56546` (24 atoms, 39.2 ms), `mc3d-9304` (38 atoms, 38.9 ms)
- moyopy: `mc3d-53623` (56 atoms, 1.55 ms), `mc3d-50685` (80 atoms, 1.55 ms), `mc3d-76057` (66 atoms, 1.5 ms), `mc3d-70081` (62 atoms, 1.44 ms), `mc3d-38413` (64 atoms, 1.39 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs spglib | 33,142 | 33,010 | 132 | — | `mc3d-51`, `mc3d-140`, `mc3d-367`, `mc3d-1456`, `mc3d-2010`, `mc3d-2103`, `mc3d-4152`, `mc3d-4256`, `mc3d-4347`, `mc3d-5277` … (+122) |
| matsci-parse vs moyopy | 33,142 | 33,140 | 2 | — | `mc3d-367`, `mc3d-54176` |
| spglib vs moyopy | 33,142 | 33,012 | 130 | — | `mc3d-51`, `mc3d-140`, `mc3d-1456`, `mc3d-2010`, `mc3d-2103`, `mc3d-4152`, `mc3d-4256`, `mc3d-4347`, `mc3d-5277`, `mc3d-6804` … (+120) |

## High-symmetry k-path (HPKOT)

![High-symmetry k-path (HPKOT)](../figures/kpath.png)

**Compared:** space group, extended Bravais lattice, path, number of explicit k-points.

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 29.4 | 0.887 | 0.798 | 1.55 | 2.43 | 4.61 | — |
| seekpath | 2.2.2 | 144 | 4.34 | 2.74 | 18 | 30.1 | 44.6 | 4.9× |

Slowest structures:

- matsci-parse: `mc3d-24675` (48 atoms, 4.61 ms), `mc3d-50685` (80 atoms, 3.43 ms), `mc3d-76057` (66 atoms, 3.4 ms), `mc3d-84483` (48 atoms, 3.36 ms), `mc3d-76558` (41 atoms, 3.35 ms)
- seekpath: `mc3d-76580` (32 atoms, 44.6 ms), `mc3d-76057` (66 atoms, 43.8 ms), `mc3d-16725` (65 atoms, 43.4 ms), `mc3d-9304` (38 atoms, 41.2 ms), `mc3d-56546` (24 atoms, 40.8 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs seekpath | 33,142 | 33,005 | 137 | — | `mc3d-51`, `mc3d-140`, `mc3d-367`, `mc3d-1456`, `mc3d-2010`, `mc3d-2103`, `mc3d-4152`, `mc3d-4256`, `mc3d-4347`, `mc3d-5277` … (+127) |

Details, matsci-parse vs seekpath: agree spacegroup: 33010

## X-ray powder pattern (Cu Kα, 2θ 0–90°)

![X-ray powder pattern (Cu Kα, 2θ 0–90°)](../figures/xrd.png)

**Compared:** peaks with scaled intensity ≥ 1e-3: same number; positions within 1e-4°, intensities within 0.01 (pairs).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 18.6 | 0.561 | 0.38 | 1.66 | 2.51 | 9.61 | — |
| pymatgen | 2026.10.24 | 794 | 24 | 16.7 | 66.1 | 110 | 471 | 43× |
| xrd-rust | 0.3.5 | 173 | 5.21 | 2.95 | 17.4 | 29.4 | 159 | 9.3× |

Slowest structures:

- matsci-parse: `mc3d-80944` (4 atoms, 9.61 ms), `mc3d-261` (2 atoms, 8.4 ms), `mc3d-33585` (4 atoms, 8.07 ms), `mc3d-437` (2 atoms, 7.46 ms), `mc3d-19966` (56 atoms, 6.08 ms)
- pymatgen: `mc3d-33585` (4 atoms, 471 ms), `mc3d-437` (2 atoms, 462 ms), `mc3d-80944` (4 atoms, 404 ms), `mc3d-261` (2 atoms, 379 ms), `mc3d-28030` (44 atoms, 353 ms)
- xrd-rust: `mc3d-80944` (4 atoms, 159 ms), `mc3d-33585` (4 atoms, 146 ms), `mc3d-261` (2 atoms, 137 ms), `mc3d-437` (2 atoms, 136 ms), `mc3d-30420` (60 atoms, 86.8 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 33,142 | 32,826 | 316 | — | `mc3d-51`, `mc3d-261`, `mc3d-541`, `mc3d-880`, `mc3d-1507`, `mc3d-1846`, `mc3d-2140`, `mc3d-2276`, `mc3d-2457`, `mc3d-2632` … (+306) |
| matsci-parse vs xrd-rust | 33,142 | 28,948 | 4,194 | — | `mc3d-3`, `mc3d-40`, `mc3d-51`, `mc3d-120`, `mc3d-140`, `mc3d-157`, `mc3d-186`, `mc3d-241`, `mc3d-250`, `mc3d-309` … (+4184) |
| pymatgen vs xrd-rust | 33,142 | 28,661 | 4,481 | — | `mc3d-3`, `mc3d-40`, `mc3d-51`, `mc3d-120`, `mc3d-140`, `mc3d-157`, `mc3d-186`, `mc3d-241`, `mc3d-250`, `mc3d-261` … (+4471) |

Details, matsci-parse vs pymatgen: check: same number of peaks; max two theta diff deg: 9.605062523121433e-06; max intensity diff: 0.0007042685923294156; failed matsciparse: —; failed reference: —

Details, matsci-parse vs xrd-rust: check: same number of peaks; max two theta diff deg: 9.605062523121433e-06; max intensity diff: 16.118766601934386; failed matsciparse: —; failed reference: —

## Neutron powder pattern (λ = 1.54184 Å)

![Neutron powder pattern (λ = 1.54184 Å)](../figures/neutron.png)

**Compared:** as for X-rays; matsci-parse uses complex scattering lengths of absorbing elements, pymatgen their real part.

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 14.4 | 0.435 | 0.28 | 1.33 | 2.17 | 8.66 | — |
| pymatgen | 2026.10.24 | 757 | 22.8 | 17 | 62.2 | 107 | 482 | 52× |

Slowest structures:

- matsci-parse: `mc3d-80944` (4 atoms, 8.66 ms), `mc3d-261` (2 atoms, 7.3 ms), `mc3d-33585` (4 atoms, 6.27 ms), `mc3d-437` (2 atoms, 6.09 ms), `mc3d-136` (66 atoms, 5.08 ms)
- pymatgen: `mc3d-33585` (4 atoms, 482 ms), `mc3d-437` (2 atoms, 443 ms), `mc3d-80944` (4 atoms, 406 ms), `mc3d-261` (2 atoms, 382 ms), `mc3d-28030` (44 atoms, 354 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 33,142 | 30,085 | 3,057 | matsci-parse 24, pymatgen 24 | `mc3d-3`, `mc3d-29`, `mc3d-39`, `mc3d-51`, `mc3d-136`, `mc3d-146`, `mc3d-149`, `mc3d-151`, `mc3d-168`, `mc3d-261` … (+3047) |

Details, matsci-parse vs pymatgen: without absorbing elements: {'compared': 29242, 'agree': 28954, 'max_intensity_diff': 0.0005813700328381626}; check: same number of peaks; max two theta diff deg: 7.375315098574134; max intensity diff: 36.32924637995409; failed matsciparse: `mc3d-976`, `mc3d-2949`, `mc3d-4436`, `mc3d-10374`, `mc3d-10774`, `mc3d-15588`, `mc3d-19531`, `mc3d-32207`, `mc3d-34776`, `mc3d-35174` … (+14); failed reference: `mc3d-976`, `mc3d-2949`, `mc3d-4436`, `mc3d-10374`, `mc3d-10774`, `mc3d-15588`, `mc3d-19531`, `mc3d-32207`, `mc3d-34776`, `mc3d-35174` … (+14)

## Structure matching (structure vs its 2×1×1 supercell)

![Structure matching (structure vs its 2×1×1 supercell)](../figures/match.png)

**Compared:** match found (expected: always).

### Performance

| Library | Version | Total (s) | Mean (ms) | Median | p95 | p99 | Max | Relative mean |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| matsci-parse | 0.18.32 | 101 | 3.05 | 2.75 | 5.16 | 6.96 | 86.5 | — |
| pymatgen | 2026.10.24 | 327 | 9.86 | 8.45 | 18 | 24.1 | 455 | 3.2× |

Slowest structures:

- matsci-parse: `mc3d-55635` (80 atoms, 86.5 ms), `mc3d-56313` (60 atoms, 42.4 ms), `mc3d-52532` (60 atoms, 42.1 ms), `mc3d-12804` (48 atoms, 39.8 ms), `mc3d-15921` (54 atoms, 30.1 ms)
- pymatgen: `mc3d-136` (66 atoms, 455 ms), `mc3d-57236` (63 atoms, 407 ms), `mc3d-42908` (60 atoms, 285 ms), `mc3d-71115` (60 atoms, 283 ms), `mc3d-58454` (60 atoms, 277 ms)

### Correctness and equivalence

| Methods | Compared | Agree | Differ | Failed | Differing structures |
|---|---:|---:|---:|---|---|
| matsci-parse vs pymatgen | 33,142 | 33,119 | 23 | — | `mc3d-1456`, `mc3d-4284`, `mc3d-8312`, `mc3d-9936`, `mc3d-14374`, `mc3d-20038`, `mc3d-32532`, `mc3d-33047`, `mc3d-34042`, `mc3d-38528` … (+13) |

Details, matsci-parse vs pymatgen: matched matsciparse: 33141; matched reference: 33120

## Derivative-structure enumeration (bcc)

![enumeration](../figures/enumeration.png)

| Composition | Size | matsci-parse: structures | time (s) | enum.x: structures | time (s) | enum.x + makestr.x: structures | time (s) | pymatgen EnumlibAdaptor: structures | time (s) | pymatgen transformation: structures | time (s) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| bcc A1/2 B1/2 | 2 | 2 | 0.00262 | 2 | 0.00624 | 2 | 0.00915 | 2 | 0.0099 | 2 | 1.4 |
| bcc A1/2 B1/2 | 4 | 5 | 0.00426 | 5 | 0.0181 | 5 | 0.0241 | 5 | 0.0223 | 5 | 1.47 |
| bcc A1/2 B1/2 | 6 | 20 | 0.00591 | 20 | 0.0441 | 20 | 0.0489 | 20 | 0.0546 | 20 | 0.0976 |
| bcc A1/2 B1/2 | 8 | 94 | 0.0174 | 94 | 0.126 | 94 | 0.123 | 94 | 0.177 | 94 | 0.338 |
| bcc A1/2 B1/2 | 10 | 263 | 0.0199 | 263 | 0.17 | 263 | 0.211 | 263 | 0.274 | 263 | 0.709 |
| bcc A1/2 B1/2 | 12 | 1,552 | 0.0546 | 1,552 | 0.689 | 1,552 | 0.87 | 1,552 | 1.58 | 1,552 | 3.4 |
| bcc A1/2 B1/2 | 14 | 3,610 | 0.0634 | 3,610 | 0.449 | 3,610 | 0.866 | 3,610 | 2.82 | 3,610 | 7.21 |
| bcc A1/2 B1/2 | 16 | 18,425 | 0.505 | 18,425 | 1.46 | 18,425 | 3.47 | 18,425 | 14.8 | 18,425 | 34.6 |
| bcc A1/4 B3/4 | 4 | 7 | 0.0025 | 7 | 0.0178 | 7 | 0.0273 | 7 | 0.0267 | 7 | 0.0509 |
| bcc A1/4 B3/4 | 8 | 42 | 0.0116 | 42 | 0.125 | 42 | 0.125 | 42 | 0.136 | 42 | 0.229 |
| bcc A1/4 B3/4 | 12 | 391 | 0.0334 | 391 | 0.678 | 391 | 0.74 | 391 | 0.871 | 391 | 1.33 |
| bcc A1/4 B3/4 | 16 | 3,010 | 0.197 | 3,010 | 1.24 | 3,010 | 1.62 | 3,010 | 3.4 | 3,010 | 6.81 |
| bcc A1/4 B3/4 | 20 | 26,199 | 0.55 | 26,199 | 3.12 | 26,199 | 6.34 | 26,199 | 25.5 | 26,199 | 61.5 |
| bcc A1/3 B1/3 C1/3 | 3 | 3 | 0.00109 | 3 | 0.0039 | 3 | 0.0112 | 3 | 0.0127 | 3 | 0.0271 |
| bcc A1/3 B1/3 C1/3 | 6 | 100 | 0.00391 | 100 | 0.039 | 100 | 0.0609 | 100 | 0.116 | 100 | 0.277 |
| bcc A1/3 B1/3 C1/3 | 9 | 1,061 | 0.0119 | 1,061 | 0.0907 | 1,061 | 0.19 | 1,061 | 0.523 | 1,061 | 1.95 |
| bcc A1/3 B1/3 C1/3 | 12 | 47,126 | 0.148 | 47,126 | 0.826 | 47,126 | 5.64 | 47,126 | 27.7 | 47,126 | 66.5 |
| bcc A1/3 B1/3 C1/3 | 15 | 675,780 | 1.98 | 675,780 | 2.93 | 675,780 | 82.5 | 675,780 | 468 | 675,780 | 1.1e+03 |

enumlib agrees with matsci-parse in 72 of 72 runs (≠ marks a different number of structures). 

