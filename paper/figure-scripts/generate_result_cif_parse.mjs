// CIF parsing with matsci-parse. Also writes results/structures.jsonl (the parsed
// structures as pymatgen dicts), the input of every Python reference, so that
// algorithm comparisons are not mixed up with parser differences.
//
// Usage: node generate_result_cif_parse.mjs <directory with the MC3D CIFs>
// Writes results/cif_parse-matsciparse.json; then run generate_result_cif_parse.py.

import { msp, loadSample, timeEach, writeJsonl, writeResult } from "./common.mjs";

const { files, texts } = loadSample();
const { ms, outputs } = await timeEach(texts, (t) => msp.fromCIF(t));
const dicts = outputs.map((s) => msp.toPymatgen(s));
writeJsonl("structures.jsonl", dicts);
writeResult("cif_parse", files.map((file, i) => ({ file, nsites: outputs[i].sites.length, ms: ms[i] })));
