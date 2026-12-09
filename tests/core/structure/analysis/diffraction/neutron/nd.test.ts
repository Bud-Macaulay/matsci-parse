import { describe, it, expect } from "vitest";
import { Structure } from "@/core/structure/structure";
import { replaceSite } from "@/core/structure/operations/sites/replaceSite";
import { calculateNdPattern, NdOptions } from "@/core/structure/analysis/diffraction/neutron/neutron";
import { calculateXrdPattern } from "@/core/structure/analysis/diffraction/xrd/xrd";
import { TWO_THETA_TOL } from "@/core/structure/analysis/diffraction/constants";
import {
  getNeutronScatteringLength,
  getNeutronScatteringLengthImaginary,
} from "@/core/data/periodictable/neutronScattering";
import { LiFePO4, Li10GeP2S12 } from "../xrd/teststrings/structures";
import { csCl as CsCl, graphite as Graphite } from "../../../../../fixtures/structures";
import {
  expectHklsClose,
  expectPatternClose,
  loadPatterns,
} from "../../../../../helpers/diffraction";

const structures: Record<string, Structure> = {
  CsCl,
  LiFePO4,
  Li10GeP2S12,
  Graphite,
};

const ndFixtures = loadPatterns(new URL("./fixtures/nd_fixtures.json", import.meta.url));

function toStructure(name: string): Structure {
  return structures[name];
}

function checkFull(name: string, patternKey: string, options?: NdOptions) {
  const structure = toStructure(name);
  const expected = ndFixtures[name][patternKey];
  const actual = calculateNdPattern(structure, options);

  expectPatternClose(actual, expected);
  expectHklsClose(
    actual.hkls.map((peak) => peak.map((f) => ({ hkl: f.hkl, multiplicity: f.multiplicity }))),
    expected.hkls,
  );
}

describe("calculateNdPattern pymatgen parity", () => {
  it("matches CsCl (0-90)", () => {
    checkFull("CsCl", "pattern_nd_0_90", { twoThetaRange: [0, 90] });

    const pattern = calculateNdPattern(toStructure("CsCl"));

    expect(pattern.twoTheta[0]).toBeCloseTo(21.107738329639844, 9);
    expect(pattern.hkls[0]).toEqual([{ hkl: [1, 0, 0], multiplicity: 6 }]);
    expect(pattern.dSpacings[0]).toBeCloseTo(4.2089999999999996, 9);
    expect(pattern.twoTheta[1]).toBeCloseTo(30.024695921112777, 9);
    expect(pattern.hkls[1]).toEqual([{ hkl: [1, 1, 0], multiplicity: 12 }]);
    expect(pattern.dSpacings[1]).toBeCloseTo(2.976212442014178, 9);
  });

  it("matches LiFePO4 second peak", () => {
    checkFull("LiFePO4", "pattern_nd_0_90");

    const pattern = calculateNdPattern(toStructure("LiFePO4"));

    expect(pattern.twoTheta[1]).toBeCloseTo(17.03504233621785, 9);
    expect(pattern.intensities[1]).toBeCloseTo(46.2985965, 6);
  });

  it("matches Li10GeP2S12 second peak", () => {
    checkFull("Li10GeP2S12", "pattern_nd_0_90");

    const pattern = calculateNdPattern(toStructure("Li10GeP2S12"));

    expect(pattern.twoTheta[1]).toBeCloseTo(14.058274883353876, 9);
    expect(pattern.intensities[1]).toBeCloseTo(3.60588013, 6);
  });

  it("matches hexagonal graphite with and without Debye-Waller", () => {
    checkFull("Graphite", "pattern_nd_0_90");

    const structure = toStructure("Graphite");
    const pattern = calculateNdPattern(structure);

    expect(pattern.twoTheta[0]).toBeCloseTo(26.21057350859598, 9);
    expect(pattern.intensities[0]).toBeCloseTo(100, 9);
    expect(pattern.twoTheta[2]).toBeCloseTo(44.39599754, 6);
    expect(pattern.intensities[2]).toBeCloseTo(42.62382517, 6);
    expect(pattern.hkls[0][0].hkl.length).toBe(4);

    const dw = calculateNdPattern(structure, { debyeWallerFactors: { C: 1 } });

    expect(dw.twoTheta[0]).toBeCloseTo(26.21057350859598, 9);
    expect(dw.intensities[0]).toBeCloseTo(100, 9);
    expect(dw.twoTheta[2]).toBeCloseTo(44.39599754, 6);
    expect(dw.intensities[2]).toBeCloseTo(39.47151705, 6);
    expectPatternClose(dw, ndFixtures.Graphite.pattern_nd_dw);
  });

  it("rejects elements without scattering lengths", () => {
    const structure = replaceSite(CsCl, 0, { ...CsCl.sites[0], species: { symbol: "Cm" } });

    expect(() => calculateNdPattern(structure)).toThrow(/no scattering coefficients for Cm/);
  });
});

describe("calculateNdPattern against the kinematic theory", () => {
  // CsCl structure with Gd on the Cs site: F(100) = b_Gd - b_Cl, F(110) = b_Gd + b_Cl,
  // so I(100) / I(110) = (6 |F(100)|^2 L(100)) / (12 |F(110)|^2 L(110)), L = 1 / (sin^2 theta cos theta).
  const gdCl = replaceSite(CsCl, 0, { ...CsCl.sites[0], species: { symbol: "Gd" } });
  const a = 4.209;
  const wavelength = 1.54184;
  const lorentz = (d: number) => {
    const theta = Math.asin(wavelength / (2 * d));
    return 1 / (Math.sin(theta) ** 2 * Math.cos(theta));
  };

  function expectedRatio(bGd: [number, number]) {
    const bCl = getNeutronScatteringLength("Cl") as number;
    const f100 = (bGd[0] - bCl) ** 2 + bGd[1] ** 2;
    const f110 = (bGd[0] + bCl) ** 2 + bGd[1] ** 2;
    return (6 * f100 * lorentz(a)) / (12 * f110 * lorentz(a / Math.SQRT2));
  }

  it("uses the complex scattering length of Gd by default", () => {
    const bGd: [number, number] = [
      getNeutronScatteringLength("Gd") as number,
      getNeutronScatteringLengthImaginary("Gd"),
    ];
    const pattern = calculateNdPattern(gdCl);

    expect(bGd[1]).toBe(-13.82);
    expect(pattern.intensities[0] / pattern.intensities[1]).toBeCloseTo(expectedRatio(bGd), 10);
  });

  it("uses only the real part when complexScatteringLengths is false", () => {
    const real = getNeutronScatteringLength("Gd") as number;
    const pattern = calculateNdPattern(gdCl, { complexScatteringLengths: false });

    expect(pattern.intensities[0] / pattern.intensities[1]).toBeCloseTo(expectedRatio([real, 0]), 10);
  });

  it("keeps the peaks at least TWO_THETA_TOL apart, in order", () => {
    for (const structure of [LiFePO4, Li10GeP2S12, Graphite]) {
      for (const pattern of [calculateNdPattern(structure), calculateXrdPattern(structure)]) {
        for (let i = 1; i < pattern.twoTheta.length; i++) {
          expect(pattern.twoTheta[i] - pattern.twoTheta[i - 1]).toBeGreaterThanOrEqual(TWO_THETA_TOL);
        }
      }
    }
  });
});
