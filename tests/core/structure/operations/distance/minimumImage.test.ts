import { describe, it, expect } from "vitest";
import { createLattice } from "@/core/lattice/lattice";
import { metricTensor } from "@/core/lattice/metricTensor";
import {
  micDisplacement,
  micDistanceSquared,
} from "@/core/structure/operations/distance/utils";
import { minimumImageDisplacement } from "@/core/structure/operations/distance/minimumImageDisplacement";
import { getDistance } from "@/core/structure/operations/distance/getDistance";
import { rng } from "../../../../helpers/lj";

/** Ground truth: every image within ±6 cells. */
function bruteForceSq(d: number[], G: Float64Array): number {
  let best = Infinity;
  for (let i = -6; i <= 6; i++)
    for (let j = -6; j <= 6; j++)
      for (let k = -6; k <= 6; k++) {
        const v = [d[0] + i, d[1] + j, d[2] + k];
        let q = 0;
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) q += v[a] * G[3 * a + b] * v[b];
        best = Math.min(best, q);
      }
  return best;
}

const CELLS: Record<string, number[]> = {
  cubic: [4, 0, 0, 0, 4, 0, 0, 0, 4],
  triclinic: [5, 0.4, -0.3, 1.2, 4.5, 0.6, -0.8, 1.1, 6.2],
  // b = 5a + ŷ: far from reduced, a ±1 image search fails here
  "sheared 5:1": [1, 0, 0, 5, 1, 0, 0, 0, 1],
  "sheared both ways": [3, 0, 0, 7, 1, 0, -4, 2, 1.5],
};

describe("minimum image", () => {
  for (const [name, B] of Object.entries(CELLS)) {
    it(`is the shortest image in a ${name} cell`, () => {
      const G = metricTensor(createLattice(B)).data;
      const r = rng(42);
      for (let t = 0; t < 300; t++) {
        const d = [3 * r() - 1.5, 3 * r() - 1.5, 3 * r() - 1.5];
        const exact = bruteForceSq(d, G);
        expect(micDistanceSquared(d[0], d[1], d[2], G)).toBeCloseTo(exact, 9);
        const v = micDisplacement(Float64Array.from(d), G);
        // a lattice translation of d, and as short as the brute-force image
        for (let k = 0; k < 3; k++) expect(Math.abs(v[k] - d[k] - Math.round(v[k] - d[k]))).toBeLessThan(1e-9);
        let q = 0;
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) q += v[a] * G[3 * a + b] * v[b];
        expect(q).toBeCloseTo(exact, 9);
      }
    });
  }

  it("Cartesian helper matches the fractional search", () => {
    const lattice = createLattice(CELLS["sheared 5:1"]);
    const d = minimumImageDisplacement(lattice, [2.6, 0.4, 0.3]);
    // the shortest image of (2.6, 0.4, 0.3) here is (−0.4, 0.4, 0.3) − nothing shorter exists
    expect(Array.from(d).map((x) => +x.toFixed(9))).toEqual([-0.4, 0.4, 0.3]);
  });

  it("getDistance uses it (sheared cell)", () => {
    const lattice = createLattice(CELLS["sheared 5:1"]);
    const s = {
      lattice,
      sites: [
        { species: { symbol: "A" }, frac: new Float64Array([0, 0, 0]) },
        { species: { symbol: "A" }, frac: new Float64Array([0.5, 0.45, 0]) },
      ],
    } as never;
    const G = metricTensor(lattice).data;
    expect(getDistance(s, 0, 1)).toBeCloseTo(Math.sqrt(bruteForceSq([0.5, 0.45, 0], G)), 9);
  });
});
