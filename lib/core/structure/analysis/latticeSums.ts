import { reciprocalLatticeCrystallographic } from "@/core/lattice/reciprocalLatticeCrystallographic";
import { createMatrix } from "@/core/matrix/matrix";
import { mul } from "@/core/matrix/operations/mul";
import { row } from "@/core/matrix/operations/row";
import { norm } from "@/core/matrix/operations/vector/norm";
import type { Vec3 } from "@/core/site/site";
import type { Structure } from "@/core/structure/structure";

// Real-space lattice sums shared by the Ewald sum and the pair distribution
// function: every pair is visited over the lattice translations that can
// bring an image within a cutoff, nearest image first.

export interface Translations {
  /** Cartesian lattice translations, 3 per entry, sorted by length. */
  T: Float64Array;
  /** |T| per entry, ascending. */
  tLen: Float64Array;
  nT: number;
}

/**
 * Real-space translations reaching every image within rmax of a pair whose
 * fractional offset is wrapped into [-0.5, 0.5]. Sorted by length so a pair
 * can stop at the first T that cannot reach the cutoff:
 * |d + T| >= |T| - |d| > rmax once |T| > rmax + |d|.
 */
export function realTranslations(
  structure: Structure,
  rmax: number,
  ctx: string,
): Translations {
  const gb = reciprocalLatticeCrystallographic(structure.lattice).basis;
  const gn = [0, 1, 2].map((i) => norm(row(gb, i)));
  if (!gn.every(Number.isFinite)) {
    throw new Error(`${ctx}: degenerate lattice`);
  }
  // |n_i| <= rmax |b*_i| + 0.5: the fractional extent along axis i of a
  // sphere of radius rmax is rmax |b*_i|, plus the wrapped offset.
  const nmax = gn.map((g) => Math.floor(rmax * g + 0.5 + 1e-9));
  const shifts: number[] = [];
  for (let ia = -nmax[0]; ia <= nmax[0]; ia++) {
    for (let ib = -nmax[1]; ib <= nmax[1]; ib++) {
      for (let ic = -nmax[2]; ic <= nmax[2]; ic++) {
        shifts.push(ia, ib, ic);
      }
    }
  }
  const T0 = mul(
    createMatrix(shifts.length / 3, 3, shifts),
    structure.lattice.basis,
  ).data;
  const nT = T0.length / 3;
  const tLen2 = new Float64Array(nT);
  for (let t = 0; t < nT; t++) {
    tLen2[t] = T0[3 * t] ** 2 + T0[3 * t + 1] ** 2 + T0[3 * t + 2] ** 2;
  }
  const order = Array.from({ length: nT }, (_, t) => t).sort(
    (a, b) => tLen2[a] - tLen2[b],
  );
  const T = new Float64Array(3 * nT);
  const tLen = new Float64Array(nT);
  for (let t = 0; t < nT; t++) {
    const o = order[t];
    T[3 * t] = T0[3 * o];
    T[3 * t + 1] = T0[3 * o + 1];
    T[3 * t + 2] = T0[3 * o + 2];
    tLen[t] = Math.sqrt(tLen2[o]);
  }
  return { T, tLen, nT };
}

/**
 * Cartesian offset r_j - r_i of the nearest image: the fractional difference
 * wrapped into [-0.5, 0.5], through the basis B (row-major). Written into
 * `out` (allocation-free).
 */
export function wrappedOffset(
  fi: Readonly<Vec3>,
  fj: Readonly<Vec3>,
  B: Float64Array,
  out: Float64Array,
): void {
  let fu = fj[0] - fi[0];
  let fv = fj[1] - fi[1];
  let fw = fj[2] - fi[2];
  fu -= Math.round(fu);
  fv -= Math.round(fv);
  fw -= Math.round(fw);
  out[0] = fu * B[0] + fv * B[3] + fw * B[6];
  out[1] = fu * B[1] + fv * B[4] + fw * B[7];
  out[2] = fu * B[2] + fv * B[5] + fw * B[8];
}

