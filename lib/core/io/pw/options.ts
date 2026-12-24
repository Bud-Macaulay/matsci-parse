/**
 * Namelists of a pw.x input as the typed options of the schema: the reverse
 * of what toPW writes.
 */

import type { QeNamelist } from "./namelist";
import type { QeCellOptions } from "./schema/cell";
import type { QeControlOptions } from "./schema/control";
import type { QeElectronsOptions } from "./schema/electrons";
import type { QeFcpOptions } from "./schema/fcp";
import type { QeIonsOptions } from "./schema/ions";
import type { QeRismOptions } from "./schema/rism";
import type { QeSystemOptions } from "./schema/system";

/** The options of each namelist; partial where the schema requires some that a file may lack. */
interface NamelistOptions {
  CONTROL: QeControlOptions;
  SYSTEM: Partial<QeSystemOptions>;
  ELECTRONS: QeElectronsOptions;
  IONS: QeIonsOptions;
  CELL: QeCellOptions;
  FCP: Partial<QeFcpOptions>;
  RISM: Partial<QeRismOptions>;
}

type Options = NamelistOptions[keyof NamelistOptions];
type Keys<T> = T extends unknown ? keyof T & string : never;
/** Options that are arrays. */
type ArrayKeys<T> = T extends unknown
  ? { [K in keyof T & string]-?: NonNullable<T[K]> extends readonly unknown[] ? K : never }[keyof T & string]
  : never;
/** Options not written in lowercase only. */
type MixedCaseKeys<K extends string> = K extends Lowercase<K> ? never : K;

// Both tables are complete: an option added to the schema and missing here is
// a type error.

const ARRAYS: Record<ArrayKeys<Options>, true> = {
  celldm: true,
  starting_charge: true,
  starting_magnetization: true,
  fixed_magnetization: true,
  efield_cart: true,
  Hubbard_occ: true,
  Hubbard_beta: true,
  angle1: true,
  angle2: true,
  london_c6: true,
  london_rvdw: true,
  nhgrp: true,
  fnhscl: true,
  solute_epsilon: true,
  solute_sigma: true,
};

const MIXED_CASE: Record<MixedCaseKeys<Keys<Options>>, true> = {
  A: true,
  B: true,
  C: true,
  cosAB: true,
  cosAC: true,
  cosBC: true,
  Hubbard_occ: true,
  Hubbard_beta: true,
};

/** Spelling in the schema of a key in lowercase. */
const SPELLING = new Map(Object.keys(MIXED_CASE).map((key) => [key.toLowerCase(), key]));

type Value = string | number | boolean;
type NestedValues = (Value | NestedValues)[];

/** The value of an entry; Fortran takes any unquoted word starting with t, .t, f or .f for a logical. */
function valueOf(namelist: QeNamelist, key: string): Value {
  const raw = namelist.values.get(key)!;
  if (namelist.strings.has(key)) return raw;
  const number = raw === "" ? Number.NaN : Number(raw);
  if (!Number.isNaN(number)) return number;
  const logical = /^\.?([tf])/i.exec(raw);
  if (logical) return logical[1].toLowerCase() === "t";
  throw new Error(`&${namelist.name}: cannot read the value '${raw}' of ${key}`);
}

/** The options in one namelist of an input; undefined if it is not there. */
export function namelistOptions<N extends keyof NamelistOptions>(
  namelists: readonly QeNamelist[],
  name: N,
): NamelistOptions[N] | undefined {
  const namelist = namelists.find((n) => n.name === name);
  if (!namelist) return undefined;

  const options: Record<string, Value | NestedValues> = {};
  for (const key of namelist.values.keys()) {
    const [, base, index] = /^([^(]+)(?:\((.*)\))?$/.exec(key)!;
    const option = SPELLING.get(base) ?? base;
    // `key = x` without an index sets the first element
    const indices = index?.split(",").map(Number) ?? (option in ARRAYS ? [1] : []);
    const value = valueOf(namelist, key);
    if (indices.length === 0) {
      options[option] ??= value;
      continue;
    }
    const known = options[option];
    let target: NestedValues = Array.isArray(known) ? known : (options[option] = []);
    for (const i of indices.slice(0, -1)) {
      target = (target[i - 1] ??= []) as NestedValues;
    }
    target[indices[indices.length - 1] - 1] = value;
  }
  return options as NamelistOptions[N];
}
