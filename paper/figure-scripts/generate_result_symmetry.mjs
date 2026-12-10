// Space groups with matsci-parse (moyo, WebAssembly), including the
// standardised primitive and conventional cells it returns.
//
// Usage: node generate_result_symmetry.mjs <directory with the MC3D CIFs>
// Writes results/symmetry-matsciparse.json; then run generate_result_symmetry.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

const SYMPREC = 1e-3;
const { files, texts } = loadSample();
await msp.initMoyo();
const S = texts.map(msp.fromCIF);
const { ms, outputs } = await timeEach(S, async (s) => (await msp.getSymmetry(s, SYMPREC)).calculationResults.number);
writeResult("symmetry", files.map((file, i) => ({ file, nsites: S[i].sites.length, ms: ms[i], spacegroup: outputs[i] })), { symprec: SYMPREC });
