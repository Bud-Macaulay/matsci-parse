// Neutron powder patterns (λ = 1.54184 Å, 2θ in [0°, 90°]) with matsci-parse.
//
// Usage: node generate_result_neutron.mjs <directory with the MC3D CIFs>
// Writes results/neutron-matsciparse.json; then run generate_result_neutron.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

const { files, texts } = loadSample();
const S = texts.map(msp.fromCIF);
const { ms, outputs } = await timeEach(S, (s) => {
  const p = msp.calculateNdPattern(s);
  return { two_theta: p.twoTheta, intensity: p.intensities };
});
// absorbing elements have a complex scattering length, which matsci-parse uses
// and pymatgen does not (it takes the real part): compared separately
const absorbing = S.map((s) => s.sites.some((site) => (msp.getNeutronScatteringLengthImaginary(site.species.symbol) ?? 0) !== 0));
writeResult("neutron", files.map((file, i) => ({ file, nsites: S[i].sites.length, ms: ms[i], absorbing: absorbing[i], ...outputs[i] })));
