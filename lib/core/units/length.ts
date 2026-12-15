import { convertMeasurement, convertMeasurementArray } from "./converter";
import { BOHR_TO_ANGSTROM } from "./codata";

/** Supported length unit identifiers. */
export type LengthUnits =
  | "angstrom"
  | "bohr"
  | "nm"
  | "pm"
  | "cm"
  | "m"
  | "um"
  | "fm";

const LengthConversions: Record<LengthUnits, number> = {
  angstrom: 1,
  bohr: BOHR_TO_ANGSTROM, // CODATA 2022 (./codata)
  nm: 10,
  pm: 0.01,
  um: 1e4,
  cm: 1e8,
  m: 1e10,
  fm: 1e-5,
};

const LengthAliases: Record<string, LengthUnits> = {
  Å: "angstrom",
  μm: "um",
};

/** Unit system for length conversions with angstrom as base. */
export const LengthUnitSystem = {
  conversions: LengthConversions,
  aliases: LengthAliases,

  convert(value: number, from: LengthUnits | string, to: LengthUnits | string) {
    return convertMeasurement(
      value,
      from as LengthUnits,
      to as LengthUnits,
      LengthConversions,
      LengthAliases,
    );
  },

  convertArray(
    arr: number[],
    from: LengthUnits | string,
    to: LengthUnits | string,
  ) {
    return convertMeasurementArray(
      arr,
      from as LengthUnits,
      to as LengthUnits,
      LengthConversions,
      LengthAliases,
    );
  },
};
