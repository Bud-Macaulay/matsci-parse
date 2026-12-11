// Kinematic electron diffraction patterns ([001] zone, 200 kV, |g| <= 1 A^-1,
// camera length 160 cm) with matsci-parse.
//
// Usage: node generate_result_electron.mjs <directory with the MC3D CIFs>
// Writes results/electron-matsciparse.json; then run generate_result_electron.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

export const OPTIONS = { zoneAxis: [0, 0, 1], voltage: 200, gMax: 1, cameraLength: 160, scaled: false };
const { files, texts } = loadSample();
const S = texts.map(msp.fromCIF);
const { ms, outputs } = await timeEach(S, (s) => {
  const p = msp.calculateElectronPattern(s, OPTIONS);
  return { hkls: p.hkls, positions: p.positions, intensities: p.intensities, dSpacings: p.dSpacings };
});
writeResult("electron", files.map((file, i) => ({ file, nsites: S[i].sites.length, ms: ms[i], ...outputs[i] })), { options: OPTIONS });
