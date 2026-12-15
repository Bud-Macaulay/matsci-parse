import { convertMeasurement, convertMeasurementArray } from "./converter";
import { EV_TO_CM1, HARTREE_TO_EV, RYDBERG_TO_EV, THZ_TO_CM1 } from "./codata";

/**
 * Supported frequency unit identifiers. Energies (meV, eV, Hartree, Rydberg)
 * are the photon/phonon energy E = hν.
 */
export type FrequencyUnits = "cm-1" | "THz" | "meV" | "eV" | "Hartree" | "Rydberg";

/** Factors to cm⁻¹ (CODATA 2022, ./codata). */
const FrequencyConversions: Record<FrequencyUnits, number> = {
  "cm-1": 1,
  THz: THZ_TO_CM1,
  meV: EV_TO_CM1 / 1000,
  eV: EV_TO_CM1,
  Hartree: HARTREE_TO_EV * EV_TO_CM1,
  Rydberg: RYDBERG_TO_EV * EV_TO_CM1,
};

const FrequencyAliases: Record<string, FrequencyUnits> = {
  "cm^-1": "cm-1",
  "cm⁻¹": "cm-1",
  "1/cm": "cm-1",
  cm1: "cm-1",
  thz: "THz",
  mev: "meV",
  ev: "eV",
  Ha: "Hartree",
  Ry: "Rydberg",
};

/**
 * Unit system for frequency conversions with cm⁻¹ as base. Conversions are
 * linear, so negative (imaginary) frequencies keep their sign.
 */
export const FrequencyUnitSystem = {
  conversions: FrequencyConversions,
  aliases: FrequencyAliases,

  convert(
    value: number,
    from: FrequencyUnits | string,
    to: FrequencyUnits | string,
  ) {
    return convertMeasurement(
      value,
      from as FrequencyUnits,
      to as FrequencyUnits,
      FrequencyConversions,
      FrequencyAliases,
    );
  },

  convertArray(
    arr: number[],
    from: FrequencyUnits | string,
    to: FrequencyUnits | string,
  ) {
    return convertMeasurementArray(
      arr,
      from as FrequencyUnits,
      to as FrequencyUnits,
      FrequencyConversions,
      FrequencyAliases,
    );
  },
};
