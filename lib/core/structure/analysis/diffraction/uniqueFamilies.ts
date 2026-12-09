/** A unique Miller-index family with its multiplicity. */
export interface MillerFamily {
  hkl: number[];
  multiplicity: number;
}

/** Key shared by all permutations (with sign changes) of a 3- or 4-index Miller index, i.e. its sorted
 * absolute values: packed into one number (negative for four indices), or a string when an index is
 * 2^13 or more. Pass d only for four indices. */
export function familyKey(a: number, b: number, c: number, d?: number): number | string {
  let t;
  a = Math.abs(a);
  b = Math.abs(b);
  c = Math.abs(c);

  // sorting network
  if (a > b) (t = a), (a = b), (b = t);
  if (b > c) (t = b), (b = c), (c = t);
  if (a > b) (t = a), (a = b), (b = t);

  if (d === undefined) {
    return c < 8192 ? (a * 8192 + b) * 8192 + c : `${a},${b},${c}`;
  }

  d = Math.abs(d);
  if (c > d) (t = c), (c = d), (d = t);
  if (b > c) (t = b), (b = c), (c = t);
  if (a > b) (t = a), (a = b), (b = t);

  return d < 8192 ? -(((a * 8192 + b) * 8192 + c) * 8192 + d) - 1 : `${a},${b},${c},${d}`;
}

/** Group Miller indices into unique families. Families must be permutations
 * of each other (same sorted absolute values).
 * @param hkls - Miller indices (all with 3, or all with 4, entries) contributing to a single diffraction peak.
 * @returns Unique families (in order of first appearance) with the
 * lexicographically largest index as representative and the family size as
 * multiplicity. */
export function getUniqueFamilies(hkls: readonly (readonly number[])[]): MillerFamily[] {
  const families = new Map<number | string, MillerFamily>();

  for (const hkl of hkls) {
    const key = familyKey(hkl[0], hkl[1], hkl[2], hkl[3]);
    const family = families.get(key);

    if (family === undefined) {
      families.set(key, { hkl: [...hkl], multiplicity: 1 });
      continue;
    }

    family.multiplicity++;

    // keep the lexicographically largest representative (the first one on ties)
    for (let i = 0; i < hkl.length; i++) {
      if (hkl[i] !== family.hkl[i]) {
        if (hkl[i] > family.hkl[i]) {
          family.hkl = [...hkl];
        }

        break;
      }
    }
  }

  return [...families.values()];
}
