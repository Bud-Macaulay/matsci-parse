// A window of eigenvalues (by index, as LAPACK's zheevx il..iu) of a sparse
// banded complex Hermitian matrix, without reducing all of it: shift-invert
// Lanczos around the window, each Ritz value refined against the matrix, and
// the result proved complete by Sylvester inertia counts. Moved from the
// tgkp app.

import { tridiagonalEigenvalues } from "./hermitian";

// ‖H z − θ z‖ of an accepted Ritz pair; the results are within ‖R‖₂ <=
// √(pairs)·RESIDUAL (< 1e-10 for the windows used) of the eigenvalues
const RESIDUAL = 1e-11;

/** Sparse matrix in CSR form, with its lower band width and a norm bound. */
interface Sparse {
  n: number;
  band: number;
  norm: number;
  rowStart: Int32Array;
  cols: Int32Array;
  vals: Float64Array;
}

/** Block LDLᴴ factorization of H − σ (see factor). */
interface Factorization {
  n: number;
  N: number;
  bb: number;
  L: Float64Array;
  Dinv: Float64Array;
  negative: number;
}

interface Candidate {
  theta: number;
  y: Float64Array;
  likely: boolean;
  z?: Float64Array;
  r?: number;
}

/** A window of eigenvalues, by index, of a sparse banded complex Hermitian
 * matrix (as LAPACK's zheevx with il..iu), without reducing all of it:
 * shift-invert Lanczos around the centre of the spectrum, each Ritz value
 * refined against the matrix, and the result proved complete by Sylvester
 * inertia counts. Faster than {@link hermitianEigenvalues} when the window is
 * a small part of a large, banded matrix.
 *
 * The factorization pivots on the 2×2 diagonal blocks (2i, 2i + 1), as in
 * tight-binding or k·p Hamiltonians with a sublattice pair per block; n must
 * be even. Returns null when the window cannot be proved (e.g. an exactly
 * degenerate pair, which single-vector Lanczos sees once, or n odd): the
 * caller then uses the dense solver. The results are within about 1e-10 of
 * the eigenvalues.
 * @param h - n×n row-major, interleaved (re, im), both triangles (not modified).
 * @param n - Matrix size.
 * @param first - Index of the first wanted eigenvalue (ascending order).
 * @param count - Number of wanted eigenvalues.
 * @returns The eigenvalues first..first + count − 1, ascending, or null. */
export function hermitianWindow(
  h: Float64Array,
  n: number,
  first: number,
  count: number,
): Float64Array | null {
  const H = sparse(h, n);
  // Centre of the spectrum (trace / n); the window is central by index
  let trace = 0;
  for (let i = 0; i < n; i++) trace += h[2 * (i * n + i)];
  // The shift: near the centre, but not near an eigenvalue (a nearly singular
  // H − σ makes the solves, and so the Lanczos basis, inaccurate). The
  // growth of the factorization tells: take the first well-conditioned one.
  let sigma = 0;
  let F: Factorization | null = null;
  for (const offset of [0.0137, -0.0173, 0.0291, -0.0331, 0.0467, -0.0523]) {
    sigma = trace / n + offset * H.norm;
    if ((F = factor(H, sigma, 1e3))) break;
  }
  if (!F) F = factor(H, (sigma = trace / n + 0.0137 * H.norm), Infinity);
  if (!F) return null;

  // Lanczos on (H − σ)^-1 from a fixed start (results independent of order)
  const maxSteps = Math.min(n, 3 * count + 60);
  const Q = new Float64Array(2 * n * (maxSteps + 1));
  const alpha: number[] = [];
  const beta: number[] = [];
  let seed = 12345;
  for (let i = 0; i < 2 * n; i++) Q[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  normalize(Q, 0, n);
  const w = new Float64Array(2 * n);
  let nextCheck = Math.min(maxSteps, count + 10);

  for (let j = 0; j < maxSteps; j++) {
    solve(F, Q, j * 2 * n, w);
    // Full reorthogonalization (also gives α_j); a second pass when the first
    // cancelled much of w (Daniel–Gragg–Kaufman–Stewart)
    let a = 0;
    let b = Math.sqrt(dot(w, 0, w, n)[0]);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i <= j; i++) {
        const [cr, ci] = dot(Q, i * 2 * n, w, n);
        if (i === j) a += cr;
        axpy(-cr, -ci, Q, i * 2 * n, w, n);
      }
      const before = b;
      b = Math.sqrt(dot(w, 0, w, n)[0]);
      if (b > 0.7 * before) break;
    }
    alpha.push(a);
    beta.push(b);
    const steps = j + 1;
    const last = steps === maxSteps || b < 1e-14 * Math.abs(a);
    // Check when j reaches count + 10, then every ~25% more steps
    if (last || steps === nextCheck) {
      nextCheck = Math.min(maxSteps, steps + Math.max(8, steps >> 2));
      const result = ritzWindow(H, F, Q, alpha, beta, steps, sigma, first, count, n);
      if (result) return result;
    }
    if (last) break;
    for (let i = 0; i < 2 * n; i++) Q[(j + 1) * 2 * n + i] = w[i] / b;
  }
  return null;
}

/** The window from the Lanczos basis, if its completeness can be proved. */
function ritzWindow(
  H: Sparse,
  F: Factorization,
  Q: Float64Array,
  alpha: number[],
  beta: number[],
  steps: number,
  sigma: number,
  first: number,
  count: number,
  n: number,
): Float64Array | null {
  // Eigenvalues of T (real symmetric tridiagonal): μ ≈ 1/(λ − σ)
  const mu = Float64Array.from(alpha.slice(0, steps));
  const off = new Float64Array(steps);
  off.set(beta.slice(0, steps - 1));
  tridiagonalEigenvalues(mu, off);
  // The candidates closest to σ (largest |μ|); eigenvectors of T only for
  // them, by inverse iteration, kept orthonormal (so the Ritz vectors are)
  const order = [...mu.keys()].filter((i) => mu[i] !== 0).sort((x, y) => Math.abs(mu[y]) - Math.abs(mu[x]));
  const candidates: Candidate[] = [];
  const ys: Float64Array[] = [];
  for (const i of order.slice(0, Math.min(order.length, count + 24))) {
    const y = tridiagonalVector(alpha, beta, steps, mu[i]);
    for (const x of ys) {
      let c = 0;
      for (let t = 0; t < steps; t++) c += x[t] * y[t];
      for (let t = 0; t < steps; t++) y[t] -= c * x[t];
    }
    let s2 = 0;
    for (let t = 0; t < steps; t++) s2 += y[t] * y[t];
    for (let t = 0; t < steps; t++) y[t] /= Math.sqrt(s2);
    ys.push(y);
    // Lanczos residual of the operator, |β y_last|, as ‖H − σ‖·it/|μ| in H
    const estimate = ((H.norm + Math.abs(sigma)) * Math.abs(beta[steps - 1] * y[steps - 1])) / Math.abs(mu[i]);
    candidates.push({ theta: sigma + 1 / mu[i], y, likely: estimate <= 1e3 * RESIDUAL });
  }
  candidates.sort((x, y) => x.theta - y.theta);
  // The run around σ of (likely) converged pairs, and whether it covers the
  // window by the inertia at σ: first by the estimates (cheap), then for real
  const run = (ok: (c: Candidate) => boolean) => {
    let lo = candidates.findIndex((c) => c.theta > sigma);
    if (lo < 0) lo = candidates.length;
    let hi = lo - 1;
    while (lo > 0 && ok(candidates[lo - 1])) lo--;
    while (hi + 1 < candidates.length && ok(candidates[hi + 1])) hi++;
    const below = candidates.slice(lo, hi + 1).filter((c) => c.theta < sigma).length;
    const covers = F.negative - below <= first && F.negative - below + hi - lo + 1 >= first + count;
    return { lo, hi, covers };
  };
  let { lo, hi, covers } = run((c) => c.likely);
  if (!covers) return null;
  // Ritz vectors of the run, refined against H itself
  const hz = new Float64Array(2 * n);
  for (let k = lo; k <= hi; k++) {
    const c = candidates[k];
    const z = (c.z = new Float64Array(2 * n));
    for (let j = 0; j < steps; j++) {
      const yj = c.y[j];
      for (let t = 0; t < 2 * n; t++) z[t] += yj * Q[j * 2 * n + t];
    }
    normalize(z, 0, n);
    multiply(H, z, hz);
    c.theta = dot(z, 0, hz, n)[0];
    let r2 = 0;
    for (let t = 0; t < 2 * n; t++) r2 += (hz[t] - c.theta * z[t]) ** 2;
    c.r = Math.sqrt(r2);
  }
  ({ lo, hi, covers } = run((c) => c.r! <= RESIDUAL));
  const pairs = candidates;
  if (!covers || hi < lo) return null;
  for (let i = lo; i <= hi; i++) if (!(pairs[i].r! <= RESIDUAL)) return null;
  for (let i = lo; i < hi; i++) if (pairs[i].theta > pairs[i + 1].theta) return null; // refined order kept
  const found = hi - lo + 1;
  // Kahan's bound needs the Ritz vectors orthonormal: check it
  for (let i = lo; i <= hi; i++) {
    for (let k = lo; k <= i; k++) {
      const [gr, gi] = dot(pairs[i].z!, 0, pairs[k].z!, n);
      if (Math.hypot(gr - (i === k ? 1 : 0), gi) > 1e-10) return null;
    }
  }

  // Proof: exactly `found` eigenvalues in [a, b], each within ε of a distinct
  // Ritz value (Kahan), so they are the eigenvalues ν(a) .. ν(a) + found - 1.
  // a and b halfway to the next Ritz values out (H − a well conditioned), at
  // least `margin` (≥ the counts' backward error) from the run.
  let eps2 = 0;
  for (let i = lo; i <= hi; i++) eps2 += pairs[i].r! ** 2;
  const margin = 2 * Math.sqrt(eps2) + 1e-9 * H.norm;
  const gap = 0.1 * H.norm; // when there is no Ritz value further out
  const a = Math.min(pairs[lo].theta - margin, (pairs[lo].theta + (lo > 0 ? pairs[lo - 1].theta : pairs[lo].theta - gap)) / 2);
  const b = Math.max(pairs[hi].theta + margin, (pairs[hi].theta + (hi + 1 < pairs.length ? pairs[hi + 1].theta : pairs[hi].theta + gap)) / 2);
  const Fa = factor(H, a);
  const Fb = factor(H, b);
  if (!Fa || !Fb || Fb.negative - Fa.negative !== found) return null;
  if (Fa.negative > first || Fa.negative + found < first + count) return null;
  const out = new Float64Array(count);
  for (let i = 0; i < count; i++) out[i] = pairs[lo + first + i - Fa.negative].theta;
  return out;
}

/** CSR of the non-zeros (and the band width and a norm bound). */
function sparse(h: Float64Array, n: number): Sparse {
  const rowStart = new Int32Array(n + 1);
  const cols: number[] = [];
  const vals: number[] = [];
  let band = 0;
  let norm = 0;
  for (let i = 0; i < n; i++) {
    let rowSum = 0;
    for (let j = 0; j < n; j++) {
      const re = h[2 * (i * n + j)];
      const im = h[2 * (i * n + j) + 1];
      if (re !== 0 || im !== 0) {
        cols.push(j);
        vals.push(re, im);
        band = Math.max(band, i - j);
        rowSum += Math.hypot(re, im);
      }
    }
    norm = Math.max(norm, rowSum);
    rowStart[i + 1] = cols.length;
  }
  return { n, band, norm: norm || 1, rowStart, cols: Int32Array.from(cols), vals: Float64Array.from(vals) };
}

function multiply(H: Sparse, x: Float64Array, y: Float64Array): void {
  const { n, rowStart, cols, vals } = H;
  for (let i = 0; i < n; i++) {
    let sr = 0;
    let si = 0;
    for (let p = rowStart[i]; p < rowStart[i + 1]; p++) {
      const j = cols[p];
      const ar = vals[2 * p];
      const ai = vals[2 * p + 1];
      sr += ar * x[2 * j] - ai * x[2 * j + 1];
      si += ar * x[2 * j + 1] + ai * x[2 * j];
    }
    y[2 * i] = sr;
    y[2 * i + 1] = si;
  }
}

// 2×2 complex matrices as 8 numbers: (re, im) of [00, 01, 10, 11]
// Max element growth (relative to ‖H‖) of the factorizations whose inertia is
// trusted: their backward error, ≲ 2·(block band + 2)·ε·growth·‖H‖ ≈ 2e-10·‖H‖,
// stays below the 1e-9·‖H‖ margin of the counts (ritzWindow)
const GROWTH = 2e4;

/** Block LDL^H of H − σ with the 2×2 diagonal blocks (2i, 2i+1) as pivots
 * (the Dirac blocks of a sublattice pair), L block unit lower, D 2×2
 * Hermitian; with its inertia. Null if a pivot is singular or the element
 * growth exceeds maxGrowth (inertia not to be trusted). */
function factor(H: Sparse, sigma: number, maxGrowth = GROWTH): Factorization | null {
  const { n, band, rowStart, cols, vals } = H;
  if (n % 2) return null;
  const N = n / 2;
  const bb = (band >> 1) + 1; // block band width
  const L = new Float64Array(8 * N * bb); // block row i: block columns i-bb .. i-1
  const D = new Float64Array(8 * N);
  const Dinv = new Float64Array(8 * N);
  const sizes = new Float64Array(N); // ‖D_j‖ (for the rounding of S·D_j^-1)
  const U = new Float64Array(8 * bb); // L_ik D_k of the current block row
  const S = new Float64Array(8);
  let negative = 0;
  let growth = 0;
  for (let i = 0; i < N; i++) {
    const c0 = Math.max(0, i - bb);
    const row = 8 * i * bb;
    // block row i of H − σ
    for (let r = 2 * i; r < 2 * i + 2; r++) {
      for (let p = rowStart[r]; p < rowStart[r + 1]; p++) {
        const c = cols[p];
        const j = c >> 1;
        if (j > i) continue;
        const at = (j === i ? 8 * i : row + 8 * (j - i + bb)) + 2 * (2 * (r & 1) + (c & 1));
        (j === i ? D : L)[at] = vals[2 * p];
        (j === i ? D : L)[at + 1] = vals[2 * p + 1];
      }
    }
    D[8 * i] -= sigma;
    D[8 * i + 6] -= sigma;
    let g = 0;
    for (let j = c0; j < i; j++) {
      // S = A_ij − Σ_k U_ik L_jk^H, L_ij = S D_j^-1, U_ij = S
      const lij = row + 8 * (j - i + bb);
      for (let t = 0; t < 8; t++) S[t] = L[lij + t];
      const rowj = 8 * j * bb;
      for (let k = Math.max(c0, j - bb); k < j; k++) subMulH(S, U, 8 * (k - i + bb), L, rowj + 8 * (k - j + bb));
      for (let t = 0; t < 8; t++) U[8 * (j - i + bb) + t] = S[t];
      mul(S, 0, Dinv, 8 * j, L, lij);
      // D_i −= U_ij L_ij^H
      subMulH(D.subarray(8 * i, 8 * i + 8), U, 8 * (j - i + bb), L, lij);
      // |L||D||L^H| and the rounding of L_ij = S·D_j^-1 (u·‖S‖‖D_j^-1‖‖D_j‖)
      g += frobenius(U, 8 * (j - i + bb)) * (frobenius(L, lij) + frobenius(Dinv, 8 * j) * sizes[j]);
    }
    // D_i Hermitian: [[p, c], [conj c, q]]
    const pr = D[8 * i];
    const qr = D[8 * i + 6];
    const cr = D[8 * i + 2];
    const ci = D[8 * i + 3];
    const det = pr * qr - cr * cr - ci * ci;
    const size = Math.abs(pr) + Math.abs(qr) + Math.hypot(cr, ci);
    if (!(Math.abs(det) > 1e-13 * size * size) || !(size > 0)) return null;
    negative += det < 0 ? 1 : pr + qr < 0 ? 2 : 0;
    // D_i^-1 = [[q, -c], [-conj c, p]] / det
    Dinv.set([qr / det, 0, -cr / det, -ci / det, -cr / det, ci / det, pr / det, 0], 8 * i);
    sizes[i] = size;
    growth = Math.max(growth, g + size, size * size * frobenius(Dinv, 8 * i));
  }
  if (!(growth <= maxGrowth * H.norm)) return null;
  return { n, N, bb, L, Dinv, negative };
}

/** S −= A·B^H (2×2 blocks at offsets) */
function subMulH(S: Float64Array, A: Float64Array, a: number, B: Float64Array, b: number): void {
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      let sr = 0;
      let si = 0;
      for (let k = 0; k < 2; k++) {
        const ar = A[a + 2 * (2 * r + k)];
        const ai = A[a + 2 * (2 * r + k) + 1];
        const br = B[b + 2 * (2 * c + k)];
        const bi = -B[b + 2 * (2 * c + k) + 1];
        sr += ar * br - ai * bi;
        si += ar * bi + ai * br;
      }
      S[2 * (2 * r + c)] -= sr;
      S[2 * (2 * r + c) + 1] -= si;
    }
  }
}

/** C = A·B (2×2 blocks at offsets) */
function mul(A: Float64Array, a: number, B: Float64Array, b: number, C: Float64Array, c: number): void {
  for (let r = 0; r < 2; r++) {
    for (let col = 0; col < 2; col++) {
      let sr = 0;
      let si = 0;
      for (let k = 0; k < 2; k++) {
        const ar = A[a + 2 * (2 * r + k)];
        const ai = A[a + 2 * (2 * r + k) + 1];
        const br = B[b + 2 * (2 * k + col)];
        const bi = B[b + 2 * (2 * k + col) + 1];
        sr += ar * br - ai * bi;
        si += ar * bi + ai * br;
      }
      C[c + 2 * (2 * r + col)] = sr;
      C[c + 2 * (2 * r + col) + 1] = si;
    }
  }
}

function frobenius(A: Float64Array, a: number): number {
  let s = 0;
  for (let t = 0; t < 8; t++) s += A[a + t] ** 2;
  return Math.sqrt(s);
}

/** x = (H − σ)^-1 y with the factorization; y at offset `at` of Y. */
function solve({ N, bb, L, Dinv }: Factorization, Y: Float64Array, at: number, x: Float64Array): void {
  // L u = y
  for (let i = 0; i < N; i++) {
    let ar = Y[at + 4 * i];
    let ai = Y[at + 4 * i + 1];
    let br = Y[at + 4 * i + 2];
    let bi = Y[at + 4 * i + 3];
    const row = 8 * i * bb;
    for (let k = Math.max(0, i - bb); k < i; k++) {
      const l = row + 8 * (k - i + bb);
      const xr = x[4 * k];
      const xi = x[4 * k + 1];
      const yr = x[4 * k + 2];
      const yi = x[4 * k + 3];
      ar -= L[l] * xr - L[l + 1] * xi + L[l + 2] * yr - L[l + 3] * yi;
      ai -= L[l] * xi + L[l + 1] * xr + L[l + 2] * yi + L[l + 3] * yr;
      br -= L[l + 4] * xr - L[l + 5] * xi + L[l + 6] * yr - L[l + 7] * yi;
      bi -= L[l + 4] * xi + L[l + 5] * xr + L[l + 6] * yi + L[l + 7] * yr;
    }
    x[4 * i] = ar;
    x[4 * i + 1] = ai;
    x[4 * i + 2] = br;
    x[4 * i + 3] = bi;
  }
  // D v = u
  for (let i = 0; i < N; i++) {
    const d = 8 * i;
    const [ar, ai, br, bi] = [x[4 * i], x[4 * i + 1], x[4 * i + 2], x[4 * i + 3]];
    x[4 * i] = Dinv[d] * ar - Dinv[d + 1] * ai + Dinv[d + 2] * br - Dinv[d + 3] * bi;
    x[4 * i + 1] = Dinv[d] * ai + Dinv[d + 1] * ar + Dinv[d + 2] * bi + Dinv[d + 3] * br;
    x[4 * i + 2] = Dinv[d + 4] * ar - Dinv[d + 5] * ai + Dinv[d + 6] * br - Dinv[d + 7] * bi;
    x[4 * i + 3] = Dinv[d + 4] * ai + Dinv[d + 5] * ar + Dinv[d + 6] * bi + Dinv[d + 7] * br;
  }
  // L^H x = v: x_k −= L_rk^H x_r
  for (let r = N - 1; r >= 0; r--) {
    const xr = x[4 * r];
    const xi = x[4 * r + 1];
    const yr = x[4 * r + 2];
    const yi = x[4 * r + 3];
    const row = 8 * r * bb;
    for (let k = Math.max(0, r - bb); k < r; k++) {
      const l = row + 8 * (k - r + bb);
      // (L^H)_{ab} = conj(L_{ba})
      x[4 * k] -= L[l] * xr + L[l + 1] * xi + L[l + 4] * yr + L[l + 5] * yi;
      x[4 * k + 1] -= L[l] * xi - L[l + 1] * xr + L[l + 4] * yi - L[l + 5] * yr;
      x[4 * k + 2] -= L[l + 2] * xr + L[l + 3] * xi + L[l + 6] * yr + L[l + 7] * yi;
      x[4 * k + 3] -= L[l + 2] * xi - L[l + 3] * xr + L[l + 6] * yi - L[l + 7] * yr;
    }
  }
}

/** x^H y of complex vectors at offsets (in complex entries ×2) */
function dot(X: Float64Array, xo: number, Y: Float64Array, n: number): [number, number] {
  let r = 0;
  let i = 0;
  for (let t = 0; t < n; t++) {
    const xr = X[xo + 2 * t];
    const xi = X[xo + 2 * t + 1];
    const yr = Y[2 * t];
    const yi = Y[2 * t + 1];
    r += xr * yr + xi * yi;
    i += xr * yi - xi * yr;
  }
  return [r, i];
}

/** y += c x (x at offset xo of X) */
function axpy(cr: number, ci: number, X: Float64Array, xo: number, y: Float64Array, n: number): void {
  for (let t = 0; t < n; t++) {
    const xr = X[xo + 2 * t];
    const xi = X[xo + 2 * t + 1];
    y[2 * t] += cr * xr - ci * xi;
    y[2 * t + 1] += cr * xi + ci * xr;
  }
}

function normalize(X: Float64Array, at: number, n: number): void {
  let s = 0;
  for (let t = 0; t < 2 * n; t++) s += X[at + t] ** 2;
  s = Math.sqrt(s);
  for (let t = 0; t < 2 * n; t++) X[at + t] /= s;
}

/** A unit eigenvector of the m×m tridiagonal (diagonal a, off-diagonal b)
 * for its eigenvalue mu: two steps of inverse iteration, LU with partial
 * pivoting (as LAPACK's dgtsv). */
function tridiagonalVector(a: number[], b: number[], m: number, mu: number): Float64Array {
  const shift = mu + Math.abs(mu) * 1e-14 + 1e-300;
  let y = new Float64Array(m).fill(1);
  for (let pass = 0; pass < 2; pass++) {
    const dl = new Float64Array(m);
    const d = new Float64Array(m);
    const du = new Float64Array(m);
    const du2 = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      d[i] = a[i] - shift;
      if (i + 1 < m) dl[i] = du[i] = b[i];
    }
    const x = y;
    for (let i = 0; i < m - 1; i++) {
      if (Math.abs(d[i]) >= Math.abs(dl[i])) {
        const f = dl[i] / (d[i] || 1e-300);
        d[i + 1] -= f * du[i];
        x[i + 1] -= f * x[i];
        dl[i] = 0;
      } else {
        // swap rows i and i+1
        const f = d[i] / dl[i];
        d[i] = dl[i];
        const t = d[i + 1];
        d[i + 1] = du[i] - f * t;
        if (i + 2 < m) {
          du2[i] = du[i + 1];
          du[i + 1] = -f * du2[i];
        }
        du[i] = t;
        const xt = x[i];
        x[i] = x[i + 1];
        x[i + 1] = xt - f * x[i + 1];
      }
    }
    for (let i = m - 1; i >= 0; i--) {
      let v = x[i];
      if (i + 1 < m) v -= du[i] * x[i + 1];
      if (i + 2 < m) v -= du2[i] * x[i + 2];
      x[i] = v / (d[i] || 1e-300);
    }
    let s = 0;
    for (let i = 0; i < m; i++) s += x[i] * x[i];
    s = Math.sqrt(s);
    for (let i = 0; i < m; i++) x[i] /= s;
    y = x;
  }
  return y;
}
