import { describe, expect, it } from "vitest";
import { createLattice } from "@/core/lattice/lattice";
import { createSite } from "@/core/site/site";
import { createSpecies } from "@/core/species/species";
import { forEachPair } from "@/core/structure/analysis/latticeSums";
import { ewaldMatrix, ewaldMatrixEnergy, ewaldSum } from "@/core/structure/analysis/ewald/ewald";
import { calculateRdf } from "@/core/structure/analysis/pairDistribution/rdf";
import type { Structure } from "@/core/structure/structure";

/** Seeded random sites, some outside the cell, in a skewed cell. */
function random(n: number, edge: number, skew: number): Structure {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  return {
    lattice: createLattice([edge, 0, 0, skew * edge, edge, 0, -skew * edge, skew * edge, edge]),
    sites: Array.from({ length: n }, (_, i) =>
      createSite(createSpecies(i % 2 ? "Cl" : "Na"), [rnd() * 3 - 1, rnd() * 3 - 1, rnd() * 3 - 1]),
    ),
  };
}

/** Every ordered pair image within rmax, by brute force: "i,j" and the distance. */
function brute(s: Structure, rmax: number, span: number): string[] {
  const B = s.lattice.basis.data;
  const out: string[] = [];
  s.sites.forEach((a, i) =>
    s.sites.forEach((b, j) => {
      for (let x = -span; x <= span; x++)
        for (let y = -span; y <= span; y++)
          for (let z = -span; z <= span; z++) {
            if (i === j && !x && !y && !z) continue;
            const d = [b.frac[0] - a.frac[0] + x, b.frac[1] - a.frac[1] + y, b.frac[2] - a.frac[2] + z];
            const r = Math.hypot(
              ...[0, 1, 2].map((k) => d[0] * B[k] + d[1] * B[3 + k] + d[2] * B[6 + k]),
            );
            if (r <= rmax) out.push(`${i},${j} ${r.toFixed(8)}`);
          }
    }),
  );
  return out.sort();
}

describe("forEachPair", () => {
  it.each([
    ["cutoff beyond the cell", 3, 4, 0.4, 9, 9],
    ["one atom", 1, 3, 0, 7, 4],
    ["several bins, skewed", 60, 12, 0.7, 5, 6],
    ["several bins, cubic", 120, 14, 0, 3, 4],
  ])("finds the same pairs as brute force: %s", (_, n, edge, skew, rmax, span) => {
    const s = random(n, edge, skew);
    const found: string[] = [];
    forEachPair(s, rmax, "test", (i, j, r2) => {
      const r = Math.sqrt(r2).toFixed(8);
      found.push(`${i},${j} ${r}`, `${j},${i} ${r}`); // both orders
    });
    expect(found.length).toBeGreaterThan(0);
    expect(found.sort()).toEqual(brute(s, rmax, span));
  });
});

it("ewaldSum's total does not depend on the eta it picks for large cells", () => {
  const s = random(120, 16, 0.3);
  const q = s.sites.map((_, i) => (i % 2 ? -1 : 1));
  const total = ewaldSum(s, q).total;
  expect(total / ewaldSum(s, q, { eta: 0.1 }).total).toBeCloseTo(1, 7);
  expect(total / ewaldMatrixEnergy(ewaldMatrix(s), q)).toBeCloseTo(1, 7);
});

it("an RDF shell on a bin edge is not split by rounding", () => {
  // 7x7x7 simple cubic, a = 3: i/7 fractions round differently from pair to pair.
  const m = 7;
  const sites = Array.from({ length: m ** 3 }, (_, i) =>
    createSite(createSpecies("Po"), [(i % m) / m, (Math.floor(i / m) % m) / m, Math.floor(i / m / m) / m]),
  );
  const lattice = createLattice([3 * m, 0, 0, 0, 3 * m, 0, 0, 0, 3 * m]);
  const { g } = calculateRdf({ lattice, sites }, { rMax: 3.2, nBins: 32 });
  expect(g.flatMap((v, k) => (v > 0 ? [k] : []))).toEqual([29]);
});
