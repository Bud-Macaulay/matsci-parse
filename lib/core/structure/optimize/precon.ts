/**
 * Exp preconditioner for structure relaxation.
 *
 * D. Packwood, J. Kermode, L. Mones, N. Bernstein, J. Woolley, N. Gould,
 * C. Ortner, G. Csányi, "A universal preconditioner for simulating
 * condensed phase materials", J. Chem. Phys. 144, 164109 (2016).
 * doi:10.1063/1.4947024
 *
 * P is a graph Laplacian over neighbours closer than rCut = 2·r_NN with
 * bond weights exp(−A·(r/r_NN − 1)), A = 3, plus c_stab·I on the
 * diagonal, the same for x, y and z. It mimics the Hessian of a generic
 * pair potential: soft long-wavelength modes get large steps, stiff local
 * ones small, so the conditioning no longer grows with system size.
 *
 * The overall scale μ does not matter here: L-BFGS scales its initial
 * inverse Hessian γ·P⁻¹ by γ = s·y / y·P⁻¹y, so P is normalised to a mean
 * diagonal of 1 and the cell coordinates get the identity.
 */
import { volume } from "@/core/lattice/volume";
import { dot } from "@/core/matrix/operations/vector/dot";
import { getNeighborList } from "../operations/neighbors";
import type { Structure } from "../structure";

/** Decay of the bond weights with distance. */
const A = 3;
/** Diagonal shift keeping P positive definite (P·1 = 0 otherwise). */
const C_STAB = 0.1;
/** Relative residual at which the sparse solves stop. */
const SOLVE_TOL = 1e-6;

/** A preconditioner over the optimizer coordinates (3n positions, then any
 * cell coordinates, on which P is the identity). */
export interface Preconditioner {
  /** z = P⁻¹·r. */
  solve(r: Float64Array): Float64Array;
  /** P·x. */
  apply(x: Float64Array): Float64Array;
}

/** Symmetric sparse n×n matrix: off-diagonal entries in CSR, the diagonal apart. */
interface SparseMatrix {
  n: number;
  rowStart: Int32Array;
  col: Int32Array;
  val: Float64Array;
  diag: Float64Array;
}

/** Shortest interatomic distance (periodic images included), or null for
 * fewer than two sites / no neighbour within a generous cutoff. */
export function nearestNeighbourDistance(structure: Structure): number | null {
  const n = structure.sites.length;
  if (n === 0) return null;
  // Start near the mean spacing; a molecule in a big box needs a few doublings.
  let cutoff = Math.min(1.5 * Math.cbrt(volume(structure.lattice) / n), 4);
  for (let tries = 0; tries < 6; tries++, cutoff *= 2) {
    let shortest = Infinity;
    for (const row of getNeighborList(structure, { cutoff })) {
      for (const nb of row) if (nb.distance > 1e-8) shortest = Math.min(shortest, nb.distance);
    }
    if (shortest < Infinity) return shortest;
  }
  return null;
}

/** The Exp preconditioner at `structure`. rNN is fixed by the caller (from
 * the starting structure, as ASE does) so that P changes smoothly. */
export function expPreconditioner(structure: Structure, rNN: number): Preconditioner {
  const P = expMatrix(structure, rNN);
  const n = P.n;
  return {
    solve(r) {
      const z = Float64Array.from(r); // cell coordinates: identity
      for (let c = 0; c < 3; c++) scatter(z, c, solveSPD(P, gather(r, c, n)));
      return z;
    },
    apply(x) {
      const y = Float64Array.from(x);
      for (let c = 0; c < 3; c++) scatter(y, c, multiply(P, gather(x, c, n)));
      return y;
    },
  };
}

/** P_ij = −w_ij, P_ii = Σ_j w_ij + C_STAB, w = exp(−A·(r/rNN − 1)) for
 * every neighbour image closer than 2·rNN; scaled to a mean diagonal of 1. */
function expMatrix(structure: Structure, rNN: number): SparseMatrix {
  const n = structure.sites.length;
  const lists = getNeighborList(structure, { cutoff: 2 * rNN });
  const rowStart = new Int32Array(n + 1);
  const col: number[] = [];
  const val: number[] = [];
  const diag = new Float64Array(n).fill(C_STAB);
  for (let i = 0; i < n; i++) {
    for (const nb of lists[i]) {
      if (nb.index === i) continue; // a self-image moves with the atom: no coupling
      const w = Math.exp(-A * (nb.distance / rNN - 1));
      col.push(nb.index);
      val.push(-w);
      diag[i] += w;
    }
    rowStart[i + 1] = col.length;
  }
  const mean = diag.reduce((sum, d) => sum + d, 0) / n;
  return {
    n,
    rowStart,
    col: Int32Array.from(col),
    val: Float64Array.from(val, (v) => v / mean),
    diag: diag.map((d) => d / mean),
  };
}

function multiply(P: SparseMatrix, x: Float64Array): Float64Array {
  const y = new Float64Array(P.n);
  for (let i = 0; i < P.n; i++) {
    let sum = P.diag[i] * x[i];
    for (let k = P.rowStart[i]; k < P.rowStart[i + 1]; k++) sum += P.val[k] * x[P.col[k]];
    y[i] = sum;
  }
  return y;
}

/** Solve P·z = b by conjugate gradients with a Jacobi (diagonal)
 * preconditioner; P is symmetric positive definite (strictly diagonally
 * dominant). Stops at |r| ≤ SOLVE_TOL·|b|. */
function solveSPD(P: SparseMatrix, b: Float64Array): Float64Array {
  const n = P.n;
  const z = new Float64Array(n);
  const r = Float64Array.from(b);
  const bNorm2 = dot(b, b);
  if (bNorm2 === 0) return z;
  const precond = (v: Float64Array) => v.map((vi, i) => vi / P.diag[i]);
  let y = precond(r);
  const p = Float64Array.from(y);
  let ry = dot(r, y);
  for (let iter = 0; iter < n + 100; iter++) {
    const q = multiply(P, p);
    const alpha = ry / dot(p, q);
    for (let i = 0; i < n; i++) {
      z[i] += alpha * p[i];
      r[i] -= alpha * q[i];
    }
    if (dot(r, r) <= SOLVE_TOL * SOLVE_TOL * bNorm2) break;
    y = precond(r);
    const ryNext = dot(r, y);
    const beta = ryNext / ry;
    ry = ryNext;
    for (let i = 0; i < n; i++) p[i] = y[i] + beta * p[i];
  }
  return z;
}

/** Component c (0 = x, 1 = y, 2 = z) of the n position triples in v. */
function gather(v: Float64Array, c: number, n: number): Float64Array {
  return Float64Array.from({ length: n }, (_, i) => v[3 * i + c]);
}

function scatter(v: Float64Array, c: number, part: Float64Array): void {
  for (let i = 0; i < part.length; i++) v[3 * i + c] = part[i];
}
