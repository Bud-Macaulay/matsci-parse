// Structure matching with matsci-parse: each structure against its 2x1x1
// supercell (a match is expected).
//
// Usage: node generate_result_match.mjs <directory with the MC3D CIFs>
// Writes results/match-matsciparse.json; then run generate_result_match.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

const { files, texts } = loadSample();
await msp.initMoyo();
const S = texts.map(msp.fromCIF);
const S2 = S.map((s) => msp.supercell(s, [2, 1, 1]));
const { ms, outputs } = await timeEach(S, async (s, i) => (await msp.matchStructures(s, S2[i])).matches);
writeResult("match", files.map((file, i) => ({ file, nsites: S[i].sites.length, ms: ms[i], matches: outputs[i] })));
