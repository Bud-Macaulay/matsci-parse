// Derivative-structure enumeration with matsci-parse on a bcc parent, for three
// compositions and increasing supercell sizes: number of distinct ordered
// structures (as Structures) and run time.
//
// Usage: node --max-old-space-size=16384 generate_result_enumeration.mjs   (the largest case holds ~0.7 M structures)
// Writes results/enumeration-matsciparse.json; then run generate_result_enumeration.py
// (enumlib on the same cases).

import { readFileSync, writeFileSync } from "node:fs";
import { msp, REPEATS } from "./common.mjs";

const BCC = [-1.5, 1.5, 1.5, 1.5, -1.5, 1.5, 1.5, 1.5, -1.5];
// [name, occupancy, supercell sizes (multiples of the composition's denominator)]
const SERIES = [
  ["bcc A1/2 B1/2", { Ag: 1 / 2, Pd: 1 / 2 }, [2, 4, 6, 8, 10, 12, 14, 16]],
  ["bcc A1/4 B3/4", { Ag: 1 / 4, Pd: 3 / 4 }, [4, 8, 12, 16, 20]],
  ["bcc A1/3 B1/3 C1/3", { Ag: 1 / 3, Pd: 1 / 3, Pt: 1 / 3 }, [3, 6, 9, 12, 15]],
];
const parent = (occ) => ({ disordered: true, lattice: msp.createLattice(BCC), sites: [msp.createDisorderedSite([0, 0, 0], occ)] });

await msp.initMoyo();
const cases = [];
for (const [name, occ, sizes] of SERIES) {
  for (const size of sizes) {
    const opts = { minSize: size, maxSize: size, maxCombinations: 1e9, maxStructures: 1e7 }; // no caps: large cases are the point
    const count = (await msp.enumerateDerivativeStructures(parent(occ), opts)).length; // warm-up
    let ms = Infinity;
    for (let r = 0; r < REPEATS; r++) {
      const t = performance.now();
      await msp.enumerateDerivativeStructures(parent(occ), opts);
      ms = Math.min(ms, performance.now() - t);
    }
    cases.push({ parent: name, size, count, ms });
    console.log(`${name.padEnd(20)} size ${String(size).padStart(2)}: ${String(count).padStart(6)} structures, ${ms.toFixed(1)} ms`);
  }
}
const pkg = JSON.parse(readFileSync(new URL("node_modules/matsci-parse/package.json", import.meta.url), "utf8"));
writeFileSync(new URL("results/enumeration-matsciparse.json", import.meta.url), JSON.stringify({
  library: "matsci-parse", version: pkg.version, runtime: `Node.js ${process.version}`, repeats: REPEATS, cases,
  // the parents, for generate_result_enumeration.py
  parents: Object.fromEntries(SERIES.map(([name, occ]) => [name, { lattice: [BCC.slice(0, 3), BCC.slice(3, 6), BCC.slice(6)], occupancy: occ }])),
}, null, 1));
