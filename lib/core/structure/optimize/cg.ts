import { createMatrix, type Matrix } from "@/core/matrix/matrix";
import { dot } from "@/core/matrix/operations/vector/dot";
import { norm } from "@/core/matrix/operations/vector/norm";
import type { Structure } from "../structure";
import {
  adaptScale,
  assemble,
  atomScale,
  cellBasis,
  cellScale,
  ensurePositiveVolume,
  rebuild,
  report,
  type Optimizer,
  type OptimizerOptions,
  type OptStep,
} from "./common";
import {
  energyTolerance,
  maxAlong,
  nextTrial,
  startSearch,
  trialStructure,
  type LineSearch,
} from "./linesearch";

/** Curvature test: a line is done once |g·d| ≤ C2·|g₀·d| (strong Wolfe). */
const C2 = 0.1;
/** Secant steps per line before moving on regardless. */
const MAX_SECANT_STEPS = 3;

/** One CG line: where it started and how far along it we went. */
interface Line {
  /** Gradient at the start (the previous gradient for the next β). */
  g0: Float64Array;
  /** Search direction. */
  d: Float64Array;
  /** g0·d. */
  slope: number;
  /** Signed distance travelled along d, in units of d. */
  travelled: number;
  secantSteps: number;
}

/**
 * Polak-Ribière (PR+) conjugate gradients with Powell restarts.
 *
 * With energies (`step(s, f, σ, E)`): a line search along each direction.
 * Armijo backtracking first; then, since CG's conjugacy needs nearly exact
 * line minima, up to MAX_SECANT_STEPS secant steps along the same line
 * until |g·d| ≤ 0.1·|g₀·d|. The first trial step on a new line is
 * a_prev·(g·d)_prev / (g·d) (Nocedal & Wright eq. 3.60), capped by the
 * trust radii. A failed search restarts along the steepest descent.
 *
 * Without energies: no line search; the unit step inside the trust radii,
 * with {@link adaptScale} as a crude step-length control.
 */
export function createCG(opts: OptimizerOptions = {}): Optimizer {
  const fmax = opts.fmax ?? 0.05;
  const smax = opts.smax ?? 0.01;
  const maxStep = opts.maxStep ?? 0.2;
  const maxCellStrain = opts.maxCellStrain ?? 0.02;

  // Previous gradient and direction, for β.
  let prevG: Float64Array | null = null;
  let prevD: Float64Array | null = null;
  // Reference cell for the position coordinates while relaxing the cell.
  let refB: Matrix | null = null;
  // With energies: the current line, its pending search, and the last
  // finished line (for the first trial step of the next).
  let line: Line | null = null;
  let search: LineSearch | null = null;
  let lastLine: { length: number; slope: number } | null = null;
  // Without energies: step-length control.
  let prevGNorm = 0;
  let scale = 1;

  function reset() {
    prevG = null;
    prevD = null;
    refB = null;
    line = null;
    search = null;
    lastLine = null;
    prevGNorm = 0;
    scale = 1;
  }

  /** PR+ direction d = −g + β·d_prev, with β = 0 (steepest descent) when
   * negative, after a Powell restart (|g·g_prev| > 0.2·|g|²), without
   * history, or when the result is not downhill. */
  function direction(g: Float64Array): Float64Array {
    let beta = 0;
    if (prevG && prevD) {
      const gg = dot(g, g);
      const gPrev = dot(g, prevG);
      const prevGG = dot(prevG, prevG);
      beta = prevGG > 0 ? (gg - gPrev) / prevGG : 0;
      if (beta < 0 || Math.abs(gPrev) > 0.2 * gg) beta = 0;
    }
    const pd = prevD;
    const d = Float64Array.from(g, (v, i) => -v + (pd ? beta * pd[i] : 0));
    return dot(d, g) < 0 ? d : Float64Array.from(g, (v) => -v);
  }

  function newLine(g0: Float64Array, d: Float64Array): Line {
    return { g0, d, slope: dot(g0, d), travelled: 0, secantSteps: 0 };
  }

  function step(structure: Structure, forces: Float64Array, stress?: Float64Array, energy?: number): OptStep {
    const n = structure.sites.length;
    const useCell = !!stress;
    const size = 3 * n + (useCell ? 9 : 0);
    const previous = prevG ?? search?.x0;
    if (previous && previous.length !== size) reset(); // different system
    const ref = useCell ? (refB ??= createMatrix(3, 3, structure.lattice.basis.data)) : structure.lattice.basis;
    const { x, g, invB } = assemble(structure, forces, stress, ref);
    const cap = (d: Float64Array) => maxAlong(d, n, invB, maxStep, maxCellStrain);

    const next =
      energy === undefined
        ? fixedStep(structure, x, g, invB, ref, useCell)
        : lineSearchStep(structure, x, g, energy, ref, useCell, cap);
    return report(next, forces, stress, fmax, smax);
  }

  /** With energies: judge the pending trial point; then backtrack, refine
   * along the same line, or start the next line from here. */
  function lineSearchStep(
    structure: Structure,
    x: Float64Array,
    g: Float64Array,
    energy: number,
    ref: Matrix,
    useCell: boolean,
    cap: (d: Float64Array) => number,
  ): Structure {
    if (search && line) {
      const retry = nextTrial(search, energy, energyTolerance(opts.energyTol, search.e0), cap);
      if (retry) {
        if (retry.steepest && !search.steepest) {
          // Restarted along −g0: the conjugacy is lost, this is a new line.
          prevG = null;
          prevD = null;
          line = newLine(retry.g0, retry.d);
        }
        search = retry;
        return trialStructure(structure, search, ref, useCell);
      }

      // Accepted. Still steep along the line? Take a secant step on it.
      line.travelled += (dot(search.d, line.d) > 0 ? 1 : -1) * search.a;
      if (Math.abs(dot(g, line.d)) > C2 * Math.abs(line.slope) && line.secantSteps < MAX_SECANT_STEPS) {
        line.secantSteps++;
        const t = secantStep(search, line, g);
        const d = t < 0 ? Float64Array.from(line.d, (v) => -v) : line.d;
        search = startSearch(x, g, energy, d, Math.abs(t), cap(d));
        return trialStructure(structure, search, ref, useCell);
      }

      // The line is done.
      lastLine = { length: Math.abs(line.travelled), slope: line.slope };
      prevG = line.g0;
      prevD = line.d;
    }

    const d = direction(g);
    line = newLine(g, d);
    const firstStep = lastLine ? (lastLine.length * lastLine.slope) / line.slope : 1;
    search = startSearch(x, g, energy, d, firstStep, cap(d));
    return trialStructure(structure, search, ref, useCell);
  }

  /** Without energies: the unit step along d, scaled by the step-length
   * control and capped per block (atoms by displacement, cell by strain). */
  function fixedStep(
    structure: Structure,
    x: Float64Array,
    g: Float64Array,
    invB: Matrix | null,
    ref: Matrix,
    useCell: boolean,
  ): Structure {
    const n = structure.sites.length;
    const gNorm = norm(g);
    if (prevG) scale = adaptScale(scale, gNorm, prevGNorm);
    prevGNorm = gNorm;
    const d = direction(g);
    prevG = g;
    prevD = d;

    const dPos = d.subarray(0, 3 * n);
    const aPos = scale * atomScale(dPos, scale, maxStep);
    const newX = Float64Array.from(x.subarray(0, 3 * n), (v, i) => v + dPos[i] * aPos);

    const B = structure.lattice.basis.data;
    let newB: Float64Array = Float64Array.from(B);
    if (useCell && invB) {
      const dCell = d.subarray(3 * n);
      const aCell = scale * cellScale(dCell, scale, invB, maxCellStrain);
      newB = cellBasis(Float64Array.from(dCell, (v, i) => x[3 * n + i] + v * aCell), ref, n);
      ensurePositiveVolume(newB, B);
    }
    return rebuild(structure, newX, newB, ref);
  }

  return { step, reset };
}

/** Secant estimate of the line minimum, as a signed distance along
 * line.d from the accepted point: fit the slope linearly between the
 * search's base point and the accepted point, and step to its zero. With
 * no positive curvature, step twice as far again in the downhill
 * direction instead. */
function secantStep(search: LineSearch, line: Line, g: Float64Array): number {
  const h = (dot(search.d, line.d) > 0 ? 1 : -1) * search.a;
  const slopeBase = dot(search.g0, line.d);
  const slopeHere = dot(g, line.d);
  const curvature = (slopeHere - slopeBase) / h;
  if (curvature > 0) return -slopeHere / curvature;
  return (slopeHere < 0 ? 2 : -2) * search.a;
}
