import { describe, it, expect } from "vitest";
import { createLattice } from "@/core/lattice/lattice";
import type { Structure } from "@/core/structure/structure";
import { calculateRdf } from "@/core/structure/analysis/pairDistribution/rdf";
import { calculatePdf } from "@/core/structure/analysis/pairDistribution/pdf";

const site = (symbol: string, frac: number[]) => ({ species: { symbol }, frac: new Float64Array(frac) });

/** Conventional rock salt NaCl, a = 5.64 A. */
const a = 5.64;
const nacl: Structure = {
  lattice: createLattice([a, 0, 0, 0, a, 0, 0, 0, a]),
  sites: [
    ...[[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]].map((f) => site("Na", f)),
    ...[[0.5, 0.5, 0.5], [0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5]].map((f) => site("Cl", f)),
  ],
};
/** Simple cubic, one atom, a = 3 A. */
const sc: Structure = { lattice: createLattice([3, 0, 0, 0, 3, 0, 0, 0, 3]), sites: [site("Po", [0, 0, 0])] };

/** Running coordination number up to r: 4 pi rho sum g(r) r^2 dr (exact shell volumes). */
function coordination(g: number[], dr: number, rho: number, upTo: number): number {
  let n = 0;
  for (let k = 0; k < g.length && (k + 1) * dr <= upTo + 1e-12; k++) {
    const lo = k * dr;
    n += rho * g[k] * 4 * Math.PI * dr * (lo * lo + lo * dr + (dr * dr) / 3);
  }
  return n;
}

describe("calculateRdf", () => {
  it("counts the coordination shells of simple cubic (6, 12, 8)", () => {
    const { g } = calculateRdf(sc, { rMax: 6, nBins: 600 });
    const dr = 0.01;
    const rho = 1 / 27;
    expect(coordination(g, dr, rho, 3.0)).toBeCloseTo(6, 10);
    expect(coordination(g, dr, rho, 4.25)).toBeCloseTo(18, 10); // shell at 3 sqrt2 = 4.243
    expect(coordination(g, dr, rho, 5.2)).toBeCloseTo(26, 10); // shell at 3 sqrt3 = 5.196
  });

  it("works beyond half the cell (periodic images), unlike minimum-image codes", () => {
    const { g } = calculateRdf(sc, { rMax: 10, nBins: 100 });
    expect(coordination(g, 0.1, 1 / 27, 10)).toBeGreaterThan(100);
  });

  it("has symmetric partials that sum to the total with atomic-fraction weights", () => {
    const { g, partials } = calculateRdf(nacl, { rMax: 8, nBins: 160 });
    expect(Object.keys(partials).sort()).toEqual(["Cl-Cl", "Cl-Na", "Na-Na"]);
    // g = c_Na^2 g_NaNa + 2 c_Na c_Cl g_NaCl + c_Cl^2 g_ClCl, c = 1/2
    g.forEach((gk, k) => {
      const sum = 0.25 * partials["Na-Na"][k] + 0.5 * partials["Cl-Na"][k] + 0.25 * partials["Cl-Cl"][k];
      expect(gk).toBeCloseTo(sum, 12);
    });
    // nearest neighbours of Na are 6 Cl at a/2: all of Na-Cl, none of Na-Na
    const firstShell = Math.ceil(a / 2 / 0.05) - 1;
    expect(partials["Cl-Na"][firstShell]).toBeGreaterThan(0);
    expect(partials["Na-Na"][firstShell]).toBe(0);
  });

  it("counts the neighbours up to r, both ways round a pair", () => {
    // Fluorite: 8 F around Ca at a√3/4, 4 Ca around F; F–F 6 at a/2; Ca–Ca 12 at a/√2.
    // Charged labels, whose own "-" also appears in the pair names.
    const a = 5.463;
    const fcc = [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]];
    const at = (symbol: string, q: number) =>
      fcc.map((f) => ({ species: { symbol }, frac: Float64Array.from(f, (x) => (x + q) % 1) }));
    const fluorite = {
      lattice: createLattice([a, 0, 0, 0, a, 0, 0, 0, a]),
      sites: [...at("Ca2+", 0), ...at("F-", 0.25), ...at("F-", 0.75)],
    };
    const { coordination: n, meanCoordination, partials } = calculateRdf(fluorite, { rMax: 6, nBins: 120 });
    const k = (r: number) => Math.round(r / 0.05) - 1;
    expect(Object.keys(partials)).toEqual(["Ca2+-Ca2+", "Ca2+-F-", "F--F-"]);
    expect(n["Ca2+"]["F-"][k(2.3)]).toBe(0);
    expect(n["Ca2+"]["F-"][k(2.5)]).toBe(8);
    expect(n["F-"]["Ca2+"][k(2.5)]).toBe(4);
    expect(n["F-"]["F-"][k(2.8)]).toBe(6);
    expect(n["Ca2+"]["Ca2+"][k(4)]).toBe(12);
    // any atom: (4 Ca with 8 + 8 F with 4) / 12
    expect(meanCoordination[k(2.5)]).toBeCloseTo(64 / 12, 12);
  });

  it("rejects bad options", () => {
    expect(() => calculateRdf(sc, { rMax: 0 })).toThrow();
    expect(() => calculateRdf(sc, { nBins: 2.5 })).toThrow();
  });
});

describe("calculatePdf", () => {
  const uiso = { Na: 0.004, Cl: 0.007 };
  // diffpy.srreal 1.5.1 PDFCalculator(rmin=0, rmax=10, rstep=0.01), electron-number table
  const rs = [1.5, 2.35, 3.2, 4.05, 4.9, 5.75, 6.6, 7.45, 8.3, 9.15];
  const diffpy = [-0.840531, -1.316496, -1.78224, 7.513024, 3.132746, -0.817955, -3.121309, -4.174212, -0.539968, -2.594096];
  const diffpyDamped = [-0.83902, -1.310692, -1.7677, 7.415082, 3.073146, -0.796604, -3.014411, -3.992923, -0.511014, -2.42604];

  it("matches diffpy (X-ray electron counts)", () => {
    const { r, g } = calculatePdf(nacl, { uiso });
    expect(r.length).toBe(1000);
    expect(r[999]).toBeCloseTo(9.99, 12);
    rs.forEach((rk, i) => expect(g[Math.round(rk / 0.01)]).toBeCloseTo(diffpy[i], 4));
  });

  it("matches diffpy with Q damping", () => {
    const { g } = calculatePdf(nacl, { uiso, qDamp: 0.04 });
    rs.forEach((rk, i) => expect(g[Math.round(rk / 0.01)]).toBeCloseTo(diffpyDamped[i], 4));
  });

  it("is the -4 pi rho0 r baseline far from any pair", () => {
    // below the first neighbour distance (2.82 A) only the baseline remains
    const { r, g } = calculatePdf(nacl, { uiso: 0.002, rMax: 2 });
    const rho0 = 8 / a ** 3;
    r.forEach((rk, k) => expect(g[k]).toBeCloseTo(-4 * Math.PI * rho0 * rk, 9));
  });

  it("rejects bad options", () => {
    expect(() => calculatePdf(nacl, { rStep: 0 })).toThrow();
    expect(() => calculatePdf(nacl, { uiso: 0 })).toThrow();
  });
});
