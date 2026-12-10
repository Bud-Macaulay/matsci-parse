// CIF writing with matsci-parse; each output is read back and compared with
// the structure written (species and fractional coordinates within 1e-6).
//
// Usage: node generate_result_cif_write.mjs <directory with the MC3D CIFs>
// Writes results/cif_write-matsciparse.json; then run generate_result_cif_write.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

const { files, texts } = loadSample();
const S = texts.map(msp.fromCIF);
const { ms, outputs } = await timeEach(S, (s) => msp.toCIF(s));
const roundTrip = (s, text) => {
  const r = msp.fromCIF(text);
  return (
    r.sites.length === s.sites.length &&
    r.sites.every((site, j) => site.species.symbol === s.sites[j].species.symbol &&
      [0, 1, 2].every((k) => Math.abs(site.frac[k] - s.sites[j].frac[k]) < 1e-6))
  );
};
writeResult("cif_write", files.map((file, i) => ({
  file, nsites: S[i].sites.length, ms: ms[i], round_trip: roundTrip(S[i], outputs[i]), cif: outputs[i],
})));
