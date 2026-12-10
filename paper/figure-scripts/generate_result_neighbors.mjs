// Neighbour lists within 3 Å with matsci-parse (number of ordered pairs).
//
// Usage: node generate_result_neighbors.mjs <directory with the MC3D CIFs>
// Writes results/neighbors-matsciparse.json; then run generate_result_neighbors.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

const CUTOFF = 3.0;
const { files, texts } = loadSample();
const S = texts.map(msp.fromCIF);
const { ms, outputs } = await timeEach(S, (s) => msp.getNeighborList(s, { cutoff: CUTOFF }).reduce((a, n) => a + n.length, 0));
writeResult("neighbors", files.map((file, i) => ({ file, nsites: S[i].sites.length, ms: ms[i], pairs: outputs[i] })), { cutoff: CUTOFF });
