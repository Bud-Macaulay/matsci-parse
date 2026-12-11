import { describe, it, expect } from "vitest";
import { createLattice } from "@/core/lattice/lattice";
import type { Structure } from "@/core/structure/structure";
import {
  calculateElectronPattern,
  electronWavelength,
} from "@/core/structure/analysis/diffraction/electron/electron";

const site = (symbol: string, frac: number[]) => ({ species: { symbol }, frac: new Float64Array(frac) });
/** Conventional fcc Al, a = 4.05 A. */
const al: Structure = {
  lattice: createLattice([4.05, 0, 0, 0, 4.05, 0, 0, 0, 4.05]),
  sites: [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]].map((f) => site("Al", f)),
};

describe("electronWavelength", () => {
  it("is the relativistic wavelength (0.02508 A at 200 kV, 0.01969 A at 300 kV)", () => {
    expect(electronWavelength(200)).toBeCloseTo(0.025079, 6);
    expect(electronWavelength(300)).toBeCloseTo(0.019687, 6);
  });
});

describe("calculateElectronPattern", () => {
  it("[001] zone of fcc: only all-even hk0 reflections appear", () => {
    const p = calculateElectronPattern(al, { zoneAxis: [0, 0, 1], gMax: 1.2 });
    expect(p.hkls.length).toBeGreaterThan(0);
    for (let i = 0; i < p.hkls.length; i++) {
      const [h, k, l] = p.hkls[i];
      expect(l).toBe(0);
      if (p.intensities[i] > 1e-9) expect((h + k) % 2 === 0 && h % 2 === 0).toBe(true);
    }
    // 200-type spots are the strongest and lie at lambda L / d
    const i200 = p.hkls.findIndex(([h, k, l]) => h === 2 && k === 0 && l === 0);
    expect(p.intensities[i200]).toBeCloseTo(100, 9);
    expect(Math.hypot(...p.positions[i200])).toBeCloseTo((p.wavelength * 160) / (4.05 / 2), 12);
  });

  it("places spots by their reciprocal vectors: x along the first spot, Friedel pairs opposite", () => {
    const p = calculateElectronPattern(al, { zoneAxis: [0, 0, 1], gMax: 1.2 });
    expect(p.positions[0][1]).toBeCloseTo(0, 12);
    expect(p.positions[0][0]).toBeGreaterThan(0);
    p.hkls.forEach(([h, k, l], i) => {
      const j = p.hkls.findIndex(([a, b, c]) => a === -h && b === -k && c === -l);
      expect(p.positions[j][0]).toBeCloseTo(-p.positions[i][0], 12);
      expect(p.positions[j][1]).toBeCloseTo(-p.positions[i][1], 12);
      expect(p.intensities[j]).toBeCloseTo(p.intensities[i], 9);
    });
  });

  it("[011] zone obeys the zone law", () => {
    const p = calculateElectronPattern(al, { zoneAxis: [0, 1, 1], gMax: 1 });
    for (const [, k, l] of p.hkls) expect(k + l).toBe(0);
  });

  it("rejects bad options", () => {
    expect(() => calculateElectronPattern(al, { zoneAxis: [0, 0, 0] })).toThrow();
    expect(() => calculateElectronPattern(al, { zoneAxis: [0.5, 0, 1] })).toThrow();
  });
});
