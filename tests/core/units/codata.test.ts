import { describe, expect, it } from "vitest";
import {
  BOHR_TO_ANGSTROM,
  BOLTZMANN_EV,
  COULOMB_EV_ANGSTROM,
  CODATA_2022,
  EV_PER_A3_TO_GPA,
  EV_TO_CM1,
  HARTREE_TO_EV,
  KCAL_PER_MOL_TO_EV,
  KJ_PER_MOL_TO_EV,
  RYDBERG_TO_EV,
  THZ_TO_CM1,
} from "@/core/units/codata";
import { EnergyUnitSystem, FrequencyUnitSystem, LengthUnitSystem } from "@/core/units";

// Reference values: NIST CODATA 2022 (https://physics.nist.gov/cuu/Constants/).
describe("CODATA 2022", () => {
  it("has the 2022 measured constants", () => {
    expect(CODATA_2022.bohrRadius).toBe(5.29177210544e-11);
    expect(CODATA_2022.hartreeInEV).toBe(27.211386245981);
    expect(CODATA_2022.vacuumPermittivity).toBe(8.8541878188e-12);
    expect(CODATA_2022.electronMass).toBe(9.1093837139e-31);
  });

  it("derives factors that match NIST's published values", () => {
    expect(BOHR_TO_ANGSTROM).toBeCloseTo(0.529177210544, 14);
    expect(HARTREE_TO_EV * EV_TO_CM1).toBeCloseTo(219474.63136314, 7); // hartree in cm⁻¹
    expect(EV_TO_CM1).toBeCloseTo(8065.543937, 6); // eV–inverse-metre relationship / 100
    expect(BOLTZMANN_EV).toBeCloseTo(8.617333262e-5, 14);
    expect(EV_PER_A3_TO_GPA).toBeCloseTo(160.2176634, 12);
    expect(THZ_TO_CM1).toBeCloseTo(33.35640951981521, 12);
    expect(KJ_PER_MOL_TO_EV).toBeCloseTo(0.010364269656262, 14);
    expect(KCAL_PER_MOL_TO_EV).toBeCloseTo(0.0433641042418, 12);
    expect(COULOMB_EV_ANGSTROM).toBeCloseTo(14.3996454687, 9);
  });

  it("is self-consistent: E_h = e²/(4π ε₀ a₀)", () => {
    const fromA0 = COULOMB_EV_ANGSTROM / BOHR_TO_ANGSTROM;
    expect(Math.abs(fromA0 / HARTREE_TO_EV - 1)).toBeLessThan(1e-11);
  });

  it("keeps Hartree ↔ Rydberg exactly 2", () => {
    expect(HARTREE_TO_EV / RYDBERG_TO_EV).toBe(2);
    expect(EnergyUnitSystem.convert(1, "Hartree", "Rydberg")).toBe(2);
    expect(EnergyUnitSystem.convert(1, "Rydberg", "Hartree")).toBe(0.5);
  });

  it("is what the unit systems use", () => {
    expect(EnergyUnitSystem.convert(1, "Hartree", "eV")).toBe(HARTREE_TO_EV);
    expect(LengthUnitSystem.convert(1, "bohr", "angstrom")).toBe(BOHR_TO_ANGSTROM);
    expect(FrequencyUnitSystem.convert(1, "eV", "cm-1")).toBe(EV_TO_CM1);
  });
});
