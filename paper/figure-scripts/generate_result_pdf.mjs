// Reduced pair distribution functions G(r) (X-ray, electron-count weights;
// 0 <= r < 10 A, step 0.01 A; U_iso = 0.005 A^2) with matsci-parse.
//
// Usage: node generate_result_pdf.mjs <directory with the MC3D CIFs>
// Writes results/pdf-matsciparse.json; then run generate_result_pdf.py.

import { msp, loadSample, timeEach, writeResult } from "./common.mjs";

const OPTIONS = { rMin: 0, rMax: 10, rStep: 0.01, uiso: 0.005, radiation: "xray" };
const { files, texts } = loadSample();
const S = texts.map(msp.fromCIF);
const { ms, outputs } = await timeEach(S, (s) => msp.calculatePdf(s, OPTIONS).g);
// 10 significant digits are plenty for a 1e-4 comparison, and keep the file small
writeResult("pdf", files.map((file, i) => ({
  file, nsites: S[i].sites.length, ms: ms[i], g: outputs[i].error ? outputs[i] : outputs[i].map((v) => +v.toPrecision(10)),
})), { options: OPTIONS });
