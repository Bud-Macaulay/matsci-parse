/**
 * FIRE 2.0, the fast inertial relaxation engine.
 *
 * - E. Bitzek, P. Koskinen, F. Gähler, M. Moseler, P. Gumbsch, "Structural
 *   relaxation made simple", Phys. Rev. Lett. 97, 170201 (2006).
 *   doi:10.1103/PhysRevLett.97.170201 (FIRE)
 * - J. Guénolé, W. G. Nöhring, A. Vaid, F. Houllé, Z. Xie, A. Prakash,
 *   E. Bitzek, "Assessment and optimization of the fast inertial relaxation
 *   engine (FIRE) for energy minimization in atomistic simulations and its
 *   implementation in LAMMPS", Comput. Mater. Sci. 175, 109584 (2020).
 *   doi:10.1016/j.commatsci.2020.109584 (FIRE 2.0: semi-implicit Euler,
 *   half-step back on uphill steps, longer delay, minimum timestep)
 *
 * Defaults follow ASE's FIRE2 (unit masses: a relaxation, not dynamics).
 */
import { createMatrix, type Matrix } from "@/core/matrix/matrix";
import { dot } from "@/core/matrix/operations/vector/dot";
import { norm } from "@/core/matrix/operations/vector/norm";
import type { Structure } from "../structure";
import {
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
import { energyTolerance } from "./linesearch";

/** Downhill steps before dt may grow and α shrink. */
const N_DELAY = 20;
/** dt growth on a downhill step (after the delay) and cut on an uphill one. */
const F_INC = 1.1;
const F_DEC = 0.5;
/** Mixing α: start value, and decay per downhill step (after the delay). */
const ALPHA_START = 0.25;
const F_ALPHA = 0.99;

export interface FIREOptions extends OptimizerOptions {
  /** Initial timestep. Default 0.1. */
  dt?: number;
  /** Maximum timestep. Default 1.0. */
  dtMax?: number;
  /** Minimum timestep. Default 2e-3. */
  dtMin?: number;
}

/**
 * FIRE 2.0 (positions + optional cell). Loop: `forces = calc(s);
 * ({ structure: s, converged } = opt.step(s, forces, stress?, energy?))`.
 *
 * Each step:
 * 1. Downhill or uphill? Downhill means the power P = F·v > 0 (and, given
 *    energies, no rise above the lowest energy seen). After N_DELAY
 *    downhill steps in a row, dt grows and α shrinks. Uphill: dt halves,
 *    α resets, the velocity is zeroed and the point is corrected: half a
 *    step back without energies (FIRE 2.0's inertia correction), or back
 *    to the lowest point seen with energies (its forces are stored, so
 *    this costs no force call).
 * 2. Semi-implicit Euler: v += dt·F, then mix v toward F̂·|v| by α.
 * 3. Move by dt·v inside the trust radii.
 *
 * Cell block: deformation-gradient coordinates c·D with force −V·σ·D⁻ᵀ/c
 * (see assemble), so isotropic stress never shears the cell. Positions live
 * in a fixed reference cell, so cell moves carry the atoms along.
 */
export function createFIRE(opts: FIREOptions = {}): Optimizer {
  const dtMax = opts.dtMax ?? 1.0;
  const dtMin = opts.dtMin ?? 2e-3;
  const dt0 = opts.dt ?? 0.1;
  const fmax = opts.fmax ?? 0.05;
  const smax = opts.smax ?? 0.01;
  const maxStep = opts.maxStep ?? 0.2;
  const maxCellStrain = opts.maxCellStrain ?? 0.02;

  let dt = dt0;
  let alpha = ALPHA_START;
  let downhillSteps = 0;
  let v: Float64Array | null = null;
  // With energies: the lowest point seen (coordinates, forces, energy).
  let lowest: { x: Float64Array; F: Float64Array; energy: number } | null = null;
  // Reference cell for the position coordinates while relaxing the cell.
  let refB: Matrix | null = null;

  function reset() {
    v = null;
    lowest = null;
    dt = dt0;
    alpha = ALPHA_START;
    downhillSteps = 0;
    refB = null;
  }

  function step(structure: Structure, forces: Float64Array, stress?: Float64Array, energy?: number): OptStep {
    const n = structure.sites.length;
    const ref = stress ? (refB ??= createMatrix(3, 3, structure.lattice.basis.data)) : structure.lattice.basis;
    const { x: xHere, g, invB } = assemble(structure, forces, stress, ref);
    // Generalized forces in optimizer coordinates (atoms, then cell).
    const FHere = Float64Array.from(g, (gi) => -gi);

    let x: Float64Array = xHere;
    let F: Float64Array = FHere;
    if (!v || v.length !== x.length) {
      v = new Float64Array(x.length); // first step, or a different system
      lowest = null;
      downhillSteps = 0;
    } else if (isDownhill(F, v, energy)) {
      downhillSteps++;
      if (downhillSteps > N_DELAY) {
        dt = Math.min(dt * F_INC, dtMax);
        alpha *= F_ALPHA;
      }
    } else {
      ({ x, F } = uphill(x, F, v, energy));
    }
    if (energy !== undefined && (!lowest || energy <= lowest.energy)) {
      lowest = { x: Float64Array.from(xHere), F: Float64Array.from(FHere), energy };
    }

    // Semi-implicit Euler, then mix the velocity toward the force direction.
    for (let i = 0; i < v.length; i++) v[i] += dt * F[i];
    const normF = norm(F);
    if (normF > 0) {
      const mix = (alpha * norm(v)) / normF;
      for (let i = 0; i < v.length; i++) v[i] = (1 - alpha) * v[i] + mix * F[i];
    }

    // Move by dt·v. Trust radii: atoms by displacement, the cell by strain,
    // each block scaled separately so a huge cell force cannot freeze the atoms.
    const vPos = v.subarray(0, 3 * n);
    const dtPos = dt * atomScale(vPos, dt, maxStep);
    const newX = Float64Array.from(x.subarray(0, 3 * n), (xi, i) => xi + vPos[i] * dtPos);

    const B = structure.lattice.basis.data;
    let newB: Float64Array = Float64Array.from(B);
    if (stress && invB) {
      const vCell = v.subarray(3 * n);
      const dtCell = dt * cellScale(vCell, dt, invB, maxCellStrain);
      newB = cellBasis(Float64Array.from(vCell, (vi, i) => x[3 * n + i] + vi * dtCell), ref, n);
      if (!ensurePositiveVolume(newB, B)) vCell.fill(0);
    }
    return report(rebuild(structure, newX, newB, ref), forces, stress, fmax, smax);
  }

  /** P = F·v > 0 and, given energies, no rise above the lowest seen. */
  function isDownhill(F: Float64Array, vel: Float64Array, energy: number | undefined): boolean {
    if (!(dot(F, vel) > 0)) return false;
    if (energy === undefined || !lowest) return true;
    return energy <= lowest.energy + energyTolerance(opts.energyTol, energy);
  }

  /** Uphill: cut dt, reset α, stop, and correct the point (see createFIRE). */
  function uphill(
    x: Float64Array,
    F: Float64Array,
    vel: Float64Array,
    energy: number | undefined,
  ): { x: Float64Array; F: Float64Array } {
    downhillSteps = 0;
    dt = Math.max(dt * F_DEC, dtMin);
    alpha = ALPHA_START;
    let corrected = { x, F };
    if (energy === undefined) {
      corrected = { x: Float64Array.from(x, (xi, i) => xi - 0.5 * dt * vel[i]), F };
    } else if (lowest && energy > lowest.energy + energyTolerance(opts.energyTol, energy)) {
      corrected = { x: Float64Array.from(lowest.x), F: Float64Array.from(lowest.F) };
    }
    // (With energies and no rise, this point is the lowest: stay.)
    vel.fill(0);
    return corrected;
  }

  return { step, reset };
}
