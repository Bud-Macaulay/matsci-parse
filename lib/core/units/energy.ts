import { convertMeasurement, convertMeasurementArray } from "./converter";
import { HARTREE_TO_EV, KCAL_PER_MOL_TO_EV, KJ_PER_MOL_TO_EV, RYDBERG_TO_EV } from "./codata";

/** Supported energy unit identifiers. */
export type EnergyUnits = "eV" | "Hartree" | "Rydberg" | "kJ/mol" | "kcal/mol";

/** eV per unit (CODATA 2022, ./codata). */
const EnergyConversions: Record<EnergyUnits, number> = {
  eV: 1,
  Hartree: HARTREE_TO_EV,
  Rydberg: RYDBERG_TO_EV,
  "kJ/mol": KJ_PER_MOL_TO_EV,
  "kcal/mol": KCAL_PER_MOL_TO_EV,
};

const EnergyAliases: Record<string, EnergyUnits> = {
  Ha: "Hartree",
  Ry: "Rydberg",
  ev: "eV",
  electronvolt: "eV",
};

/** Unit system for energy conversions with eV as base. */
export const EnergyUnitSystem = {
  conversions: EnergyConversions,
  aliases: EnergyAliases,

  convert(value: number, from: EnergyUnits | string, to: EnergyUnits | string) {
    return convertMeasurement(
      value,
      from as EnergyUnits,
      to as EnergyUnits,
      EnergyConversions,
      EnergyAliases,
    );
  },

  convertArray(
    arr: number[],
    from: EnergyUnits | string,
    to: EnergyUnits | string,
  ) {
    return convertMeasurementArray(
      arr,
      from as EnergyUnits,
      to as EnergyUnits,
      EnergyConversions,
      EnergyAliases,
    );
  },
};
