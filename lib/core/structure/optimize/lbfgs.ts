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
import { expPreconditioner, nearestNeighbourDistance, type Preconditioner } from "./precon";

/** Number of (s, y) pairs kept. */
const MEMORY = 10;

export interface LBFGSOptions extends OptimizerOptions {
  /** "exp": the Exp preconditioner (Packwood et al. 2016, see precon.ts)
   * as the initial inverse Hessian. Pays off for large, soft systems (long
   * wavelength modes); costs a neighbour list now and then and two sparse
   * solves per step. Default off. */
  precon?: "exp" | null;
}

/**
 * L-BFGS: a quasi-Newton step d = −H⁻¹·g, with H⁻¹ built from the last
 * MEMORY steps s and gradient changes y (two-loop recursion). Pairs with
 * non-positive curvature (s·y ≤ 0) are skipped rather than damped.
 *
 * With energies (`step(s, f, σ, E)`): a backtracking line search along d,
 * starting from the unit step capped by the trust radii (maxStep,
 * maxCellStrain). When the search fails, the memory is cleared and the
 * search restarts along the steepest descent.
 *
 * Without energies: no line search; the unit step inside the trust radii,
 * with {@link adaptScale} as a crude step-length control.
 */
export function createLBFGS(opts: LBFGSOptions = {}): Optimizer {
  const fmax = opts.fmax ?? 0.05;
  const smax = opts.smax ?? 0.01;
  const maxStep = opts.maxStep ?? 0.2;
  const maxCellStrain = opts.maxCellStrain ?? 0.02;

  // Curvature memory.
  let sHist: Float64Array[] = [];
  let yHist: Float64Array[] = [];
  // Reference cell for the position coordinates while relaxing the cell.
  let refB: Matrix | null = null;
  // With energies: the pending line search.
  let search: LineSearch | null = null;
  // Without energies: the previous point and the step-length control.
  let prevX: Float64Array | null = null;
  let prevG: Float64Array | null = null;
  let prevGNorm = 0;
  let scale = 1;
  // Preconditioner, the positions it was built at, and r_NN (fixed at the start).
  let precon: Preconditioner | null = null;
  let preconAt: Float64Array | null = null;
  let rNN: number | null = null;

  function reset() {
    sHist = [];
    yHist = [];
    refB = null;
    search = null;
    prevX = null;
    prevG = null;
    prevGNorm = 0;
    scale = 1;
    precon = null;
    preconAt = null;
    rNN = null;
  }

  /** Store a step s and its gradient change y, if the curvature s·y > 0. */
  function remember(s: Float64Array, y: Float64Array) {
    if (!(dot(s, y) > 1e-10)) return;
    sHist.push(s);
    yHist.push(y);
    if (sHist.length > MEMORY) {
      sHist.shift();
      yHist.shift();
    }
  }

  /** H₀⁻¹·v: P⁻¹·v when preconditioned, else v. */
  function initialInverse(v: Float64Array): Float64Array {
    return precon ? precon.solve(v) : Float64Array.from(v);
  }

  /** Two-loop recursion (Nocedal & Wright, alg. 7.4): H⁻¹·g with
   * H₀⁻¹ = γ·P⁻¹ (P = I unpreconditioned), γ = s·y / y·P⁻¹y from the
   * newest pair. With an empty memory this is just P⁻¹·g. */
  function inverseHessianTimes(g: Float64Array): Float64Array {
    const m = sHist.length;
    const rho = sHist.map((s, i) => 1 / dot(s, yHist[i]));
    const alpha = new Float64Array(m);
    const q = Float64Array.from(g);
    for (let i = m - 1; i >= 0; i--) {
      alpha[i] = rho[i] * dot(sHist[i], q);
      for (let j = 0; j < q.length; j++) q[j] -= alpha[i] * yHist[i][j];
    }
    const r = initialInverse(q);
    if (m > 0) {
      const y = yHist[m - 1];
      const gamma = dot(sHist[m - 1], y) / dot(y, initialInverse(y));
      for (let j = 0; j < r.length; j++) r[j] *= gamma;
    }
    for (let i = 0; i < m; i++) {
      const beta = rho[i] * dot(yHist[i], r);
      for (let j = 0; j < r.length; j++) r[j] += sHist[i][j] * (alpha[i] - beta);
    }
    return r;
  }

  /** Rebuild P once an atom moved more than 0.1·r_NN since it was built
   * (as ASE does): P changes slowly, and the neighbour list is not free. */
  function updatePrecon(structure: Structure, x: Float64Array) {
    if (opts.precon !== "exp") return;
    rNN ??= nearestNeighbourDistance(structure);
    if (!rNN) return;
    if (precon && preconAt && maxAtomShift(x, preconAt, structure.sites.length) <= 0.1 * rNN) return;
    precon = expPreconditioner(structure, rNN);
    preconAt = Float64Array.from(x);
  }

  /** The L-BFGS direction −H⁻¹·g; steepest descent (and a cleared memory)
   * if that is not downhill. */
  function direction(structure: Structure, x: Float64Array, g: Float64Array): Float64Array {
    updatePrecon(structure, x);
    const d = inverseHessianTimes(g);
    for (let i = 0; i < d.length; i++) d[i] = -d[i];
    if (dot(d, g) < 0) return d;
    sHist = [];
    yHist = [];
    return Float64Array.from(g, (v) => -v);
  }

  function step(structure: Structure, forces: Float64Array, stress?: Float64Array, energy?: number): OptStep {
    const n = structure.sites.length;
    const useCell = !!stress;
    const size = 3 * n + (useCell ? 9 : 0);
    const previous = prevX ?? search?.x0;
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

  /** With energies: judge the pending trial point, then either try
   * another point on the same line or start a new line from here. */
  function lineSearchStep(
    structure: Structure,
    x: Float64Array,
    g: Float64Array,
    energy: number,
    ref: Matrix,
    useCell: boolean,
    cap: (d: Float64Array) => number,
  ): Structure {
    if (search) {
      const retry = nextTrial(search, energy, energyTolerance(opts.energyTol, search.e0), cap);
      if (retry) {
        if (retry.steepest && !search.steepest) {
          sHist = [];
          yHist = [];
        }
        search = retry;
        return trialStructure(structure, search, ref, useCell);
      }
      // Accepted: learn the curvature along the step just taken.
      const ls = search;
      remember(
        Float64Array.from(ls.d, (v) => v * ls.a),
        Float64Array.from(g, (v, i) => v - ls.g0[i]),
      );
    }
    const d = direction(structure, x, g);
    search = startSearch(x, g, energy, d, 1, cap(d));
    return trialStructure(structure, search, ref, useCell);
  }

  /** Without energies: the unit step x − H⁻¹·g, scaled by the step-length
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
    if (prevX && prevG) {
      const px = prevX;
      const pg = prevG;
      remember(
        Float64Array.from(x, (v, i) => v - px[i]),
        Float64Array.from(g, (v, i) => v - pg[i]),
      );
    }
    prevX = x;
    prevG = g;

    updatePrecon(structure, x);
    const r = inverseHessianTimes(g);
    const rPos = r.subarray(0, 3 * n);
    const aPos = scale * atomScale(rPos, scale, maxStep);
    const newX = Float64Array.from(x.subarray(0, 3 * n), (v, i) => v - rPos[i] * aPos);

    const B = structure.lattice.basis.data;
    let newB: Float64Array = Float64Array.from(B);
    if (useCell && invB) {
      const rCell = r.subarray(3 * n);
      const aCell = scale * cellScale(rCell, scale, invB, maxCellStrain);
      newB = cellBasis(Float64Array.from(rCell, (v, i) => x[3 * n + i] - v * aCell), ref, n);
      ensurePositiveVolume(newB, B);
    }
    return rebuild(structure, newX, newB, ref);
  }

  return { step, reset };
}

/** Largest displacement of any atom between two coordinate vectors. */
function maxAtomShift(x: Float64Array, y: Float64Array, n: number): number {
  let max = 0;
  for (let i = 0; i < 3 * n; i += 3) {
    max = Math.max(max, Math.hypot(x[i] - y[i], x[i + 1] - y[i + 1], x[i + 2] - y[i + 2]));
  }
  return max;
}
