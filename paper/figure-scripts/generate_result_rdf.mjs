// Radial distribution functions (total and partial, r <= 6 A, 120 bins) with matsci-parse.
//
// Usage: node generate_result_rdf.mjs <directory with the MC3D CIFs>
// Writes results/rdf-matsciparse.json; then run generate_result_rdf.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

export const OPTIONS = { rMax: 6, nBins: 120 };
const { files, texts } = loadSample();
const S = texts.map(msp.fromCIF);
const { ms, outputs } = await timeEach(S, (s) => {
  const r = msp.calculateRdf(s, OPTIONS);
  return { g: r.g, partials: r.partials };
});
writeResult("rdf", files.map((file, i) => ({ file, nsites: S[i].sites.length, ms: ms[i], ...outputs[i] })), { options: OPTIONS });
