// High-symmetry k-paths (HPKOT, as SeeK-path) with matsci-parse.
//
// Usage: node generate_result_kpath.mjs <directory with the MC3D CIFs>
// Writes results/kpath-matsciparse.json; then run generate_result_kpath.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

// SeeK-path's get_explicit_k_path defaults, with the tolerance of the other experiments
const OPTIONS = { withTimeReversal: true, referenceDistance: 0.025, symprec: 1e-3 };
const { files, texts } = loadSample();
await msp.initMoyo();
const S = texts.map(msp.fromCIF);
const { ms, outputs } = await timeEach(S, async (s) => {
  const r = await msp.getExplicitKPath(s, OPTIONS);
  return {
    spacegroup: r.spacegroup_number,
    bravais_extended: r.bravais_lattice_extended,
    path: r.path,
    nkpoints: r.explicit_kpoints_rel.length,
  };
});
writeResult("kpath", files.map((file, i) => ({ file, nsites: S[i].sites.length, ms: ms[i], ...outputs[i] })), { options: OPTIONS });
