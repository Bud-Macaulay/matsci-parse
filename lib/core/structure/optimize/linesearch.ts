/**
 * Backtracking line search for the optimizers' reverse-communication loop.
 *
 * The caller cannot evaluate energies itself: each trial point is handed
 * back as the next structure, and its energy arrives with the next step()
 * call. A `LineSearch` is the state between those calls: the base point
 * x0 (energy e0, gradient g0), the direction d and the trial step a.
 */
import type { Matrix } from "@/core/matrix/matrix";
import { dot } from "@/core/matrix/operations/vector/dot";
import type { Structure } from "../structure";
import { atomScale, cellBasis, cellScale, ensurePositiveVolume, rebuild } from "./common";

/** Sufficient-decrease constant of the Armijo test. */
const C1 = 1e-4;
/** Backtracks before a direction is given up. */
const MAX_BACKTRACKS = 8;

export interface LineSearch {
  x0: Float64Array;
  g0: Float64Array;
  e0: number;
  d: Float64Array;
  /** Directional derivative g0·d (negative: d is a descent direction). */
  slope: number;
  /** Trial step length: the trial point is x0 + a·d. */
  a: number;
  backtracks: number;
  /** d is the steepest descent −g0 (a restart after a failed search). */
  steepest: boolean;
}

/** Start a search from (x0, g0, e0) along the descent direction d with
 * trial step a (capped by `maxA`, the trust radius along d). */
export function startSearch(
  x0: Float64Array,
  g0: Float64Array,
  e0: number,
  d: Float64Array,
  a: number,
  maxA: number,
  steepest = false,
): LineSearch {
  return { x0, g0, e0, d, slope: dot(g0, d), a: Math.min(a, maxA), backtracks: 0, steepest };
}

/**
 * Judge the trial point x0 + a·d, whose energy is `energy`.
 *
 * - Sufficient decrease (Armijo: E ≤ e0 + c1·a·slope + tol): returns null,
 *   the trial point is accepted.
 * - Otherwise shrink a to the minimum of the quadratic through e0, the
 *   slope at 0 and E(a), clamped to [0.1·a, 0.5·a], and return the search.
 * - Out of backtracks: restart from x0 along the steepest descent (the
 *   returned search has `steepest` set, so the caller can drop its
 *   history). If that was already the steepest descent, the energy is
 *   too noisy for the test: accept (return null) and move on.
 *
 * `tol` absorbs energy noise; `maxAlongSteepest` gives the trust radius
 * along the restart direction.
 */
export function nextTrial(
  ls: LineSearch,
  energy: number,
  tol: number,
  maxAlongSteepest: (d: Float64Array) => number,
): LineSearch | null {
  const { a, slope, e0 } = ls;
  if (energy <= e0 + C1 * a * slope + tol) return null;

  if (ls.backtracks < MAX_BACKTRACKS) {
    const curvature = energy - e0 - slope * a;
    const aQuadratic = curvature > 0 ? (-slope * a * a) / (2 * curvature) : 0.5 * a;
    return { ...ls, a: Math.min(0.5 * a, Math.max(0.1 * a, aQuadratic)), backtracks: ls.backtracks + 1 };
  }

  if (ls.steepest) return null;
  const d = Float64Array.from(ls.g0, (v) => -v);
  return startSearch(ls.x0, ls.g0, e0, d, a, maxAlongSteepest(d), true);
}

/** Largest step along d (optimizer coordinates: atoms, then cell) inside
 * the trust radii: no atom moves more than maxStep, no strain component
 * exceeds maxCellStrain. */
export function maxAlong(
  d: Float64Array,
  n: number,
  invB: Matrix | null,
  maxStep: number,
  maxCellStrain: number,
): number {
  // atomScale / cellScale give min(1, cap / |dt·d|); with a huge dt the
  // cap always binds, so scale·dt is the largest allowed step.
  const dt = 1e12;
  let a = atomScale(d.subarray(0, 3 * n), dt, maxStep) * dt;
  if (invB && d.length > 3 * n) {
    a = Math.min(a, cellScale(d.subarray(3 * n), dt, invB, maxCellStrain) * dt);
  }
  return a;
}

/** The trial structure at x0 + a·d (see assemble for the coordinates). */
export function trialStructure(
  structure: Structure,
  ls: LineSearch,
  ref: Matrix,
  useCell: boolean,
): Structure {
  const n = structure.sites.length;
  const x = Float64Array.from(ls.x0, (v, i) => v + ls.a * ls.d[i]);
  const B = structure.lattice.basis.data;
  let newB: Float64Array = Float64Array.from(B);
  if (useCell) {
    newB = cellBasis(x.subarray(3 * n), ref, n);
    ensurePositiveVolume(newB, B);
  }
  return rebuild(structure, x.subarray(0, 3 * n), newB, ref);
}

/** Energy noise tolerated by the energy tests: `tol` if given, else
 * double-precision noise of |E| (enough for analytic potentials). */
export function energyTolerance(tol: number | undefined, energy: number): number {
  return tol ?? 1e-10 * Math.max(1, Math.abs(energy));
}
