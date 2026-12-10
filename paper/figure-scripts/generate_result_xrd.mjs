// X-ray powder patterns (Cu Kα, 2θ in [0°, 90°]) with matsci-parse.
//
// Usage: node generate_result_xrd.mjs <directory with the MC3D CIFs>
// Writes results/xrd-matsciparse.json; then run generate_result_xrd.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

const { files, texts } = loadSample();
const S = texts.map(msp.fromCIF);
const { ms, outputs } = await timeEach(S, (s) => {
  const p = msp.calculateXrdPattern(s);
  return { two_theta: p.twoTheta, intensity: p.intensities };
});
writeResult("xrd", files.map((file, i) => ({ file, nsites: S[i].sites.length, ms: ms[i], ...outputs[i] })));
