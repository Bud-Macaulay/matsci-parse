/**
 * Minkowski reduction of an n×n lattice basis (rows are basis vectors).
 *
 * The implementation is optimized for small dimensions (particularly n <= 4).
 *
 * It follows the definition directly. For each row i in turn:
 *
 *   1. Find the shortest lattice vector v = Σ x_j b_j that extends the rows
 *      already fixed (b_0..b_{i-1}) to a basis, i.e. gcd(x_i, …, x_{n-1}) = 1,
 *      by bounded enumeration over the Gram matrix.
 *   2. Complete (x_i, …, x_{n-1}) to a unimodular matrix and apply it to the
 *      open rows, then add the fixed rows' share, so that row i becomes v.
 *   3. Size-reduce the remaining rows against it.
 *
 * Geometric computations use Float64 arithmetic. Transformation entries are
 * integer-valued and are stored in Float64Array to match the Matrix API.
 *
 * @see https://en.wikipedia.org/wiki/Lattice_reduction
 * @see https://en.wikipedia.org/wiki/Minkowski%27s_theorem
 */

import { Matrix, createMatrix } from "../../matrix";
import { gcd } from "../../../math/numeric";
import { choleskyInto } from "../cholesky";
import { determinant } from "../determinant";
import { gram } from "../gram";
import { inverseSmall } from "../inverse/inverseSmall";

export interface MinkowskiResult {
  /** The Minkowski-reduced basis matrix (rows are lattice vectors). */
  basis: Matrix;

  /** Unimodular U such that reduced = U × original. */
  transform: Matrix;
}

/* -------------------------------------------------------------------------- */
/* Integer helpers                                                            */
/* -------------------------------------------------------------------------- */

/** gcd of the entries from `from` on. */
function vecGcd(v: Int32Array, from: number): number {
  let g = 0;

  for (let i = from; i < v.length; i++) {
    g = gcd(g, v[i]);

    if (g === 1) return 1;
  }

  return g;
}

/**
 * Extended Euclidean algorithm.
 *
 * Returns [g, x, y] such that x*a + y*b = g >= 0.
 */
function bezout(a: number, b: number): [number, number, number] {
  let oldR = Math.trunc(a);
  let r = Math.trunc(b);

  let oldS = 1;
  let s = 0;

  let oldT = 0;
  let t = 1;

  while (r !== 0) {
    const q = Math.trunc(oldR / r);

    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
    [oldT, t] = [t, oldT - q * t];
  }

  if (oldR < 0) {
    return [-oldR, -oldS, -oldT];
  }

  return [oldR, oldS, oldT];
}

/* -------------------------------------------------------------------------- */
/* Unimodular completion                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Complete a primitive vector v to an m×m unimodular matrix whose first row
 * is exactly v.
 *
 * We construct a unimodular row-operation matrix E such that
 *
 *     E × v = e₁
 *
 * and return E⁻¹. Since E consists only of elementary unimodular operations,
 * E⁻¹ is also unimodular.
 *
 * This avoids generic matrix inversion entirely.
 */
function completeToUnimodular(v: Int32Array, m: number): Float64Array {
  const T = new Float64Array(m * m);

  for (let i = 0; i < m; i++) {
    T[i * m + i] = 1;
  }

  const w = new Int32Array(v);

  // From the last entry up, so that each gcd ends in w[i] and the final one in w[0].
  for (let i = m - 2; i >= 0; i--) {
    const a = w[i];
    const b = w[i + 1];

    if (b === 0 && a >= 0) continue;

    const [g, p, q] = bezout(a, b);

    const r = -b / g;
    const s = a / g;

    w[i] = g;
    w[i + 1] = 0;

    for (let row = 0; row < m; row++) {
      const base = row * m;

      const x = T[base + i];
      const y = T[base + i + 1];

      T[base + i] = p * x + q * y;
      T[base + i + 1] = r * x + s * y;
    }
  }

  /*
   * v × T = (1, 0, ..., 0).
   *
   * Therefore the first row of T⁻¹ is exactly v.
   *
   * T is unimodular (det ±1), so the inverse is integral up to fp error:
   * round it back to integers.
   *
   * Do not modify that row afterward: doing so can destroy unimodularity.
   */
  const out = inverseSmall(createMatrix(m, m, T)).data;

  for (let i = 0; i < out.length; i++) {
    out[i] = Math.round(out[i]);
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/* Cholesky / SVP                                                             */
/* -------------------------------------------------------------------------- */

/** Relative margin by which a vector must be shorter to replace the best one, so
 * that round-off does not reorder vectors of equal length. */
const SHORTER = 1 - 1e-12;

/**
 * Coefficients x of the shortest vector with Gram matrix G (m×m) whose entries
 * from `cur` on have gcd 1, i.e. that extends rows 0..cur-1 to a basis.
 */
function shortestExtending(G: Float64Array, m: number, cur: number): Int32Array {
  const best = new Int32Array(m);
  const current = new Int32Array(m);

  let bestLen2 = Infinity;

  /*
   * Coordinate vectors provide an immediate upper bound.
   */
  for (let i = cur; i < m; i++) {
    const len2 = G[i * m + i];

    if (len2 < bestLen2 * SHORTER) {
      bestLen2 = len2;
      best.fill(0);
      best[i] = 1;
    }
  }

  const L = new Float64Array(m * m);

  if (!choleskyInto(G, m, L)) {
    return best;
  }

  function enumerate(k: number, partial: number): void {
    if (k < 0) {
      if (partial >= bestLen2 * SHORTER) return;

      if (vecGcd(current, cur) !== 1) return;

      bestLen2 = partial;
      best.set(current);

      return;
    }

    const diagonal = L[k * m + k];

    if (diagonal === 0) return;

    let centerNumerator = 0;

    for (let j = k + 1; j < m; j++) {
      centerNumerator += L[j * m + k] * current[j];
    }

    const remaining = bestLen2 - partial;

    if (remaining <= 0) return;

    const radius = Math.sqrt(remaining);

    const center = -centerNumerator / diagonal;

    const delta = radius / Math.abs(diagonal);

    const lo = Math.ceil(center - delta);
    const hi = Math.floor(center + delta);

    if (lo > hi) return;

    const nearest = Math.round(center);

    for (let offset = 0; ; offset++) {
      let visited = false;

      const left = nearest - offset;

      if (left >= lo && left <= hi) {
        current[k] = left;

        const y = diagonal * left + centerNumerator;

        const next = partial + y * y;

        if (next < bestLen2) {
          enumerate(k - 1, next);
        }

        visited = true;
      }

      if (offset !== 0) {
        const right = nearest + offset;

        if (right >= lo && right <= hi) {
          current[k] = right;

          const y = diagonal * right + centerNumerator;

          const next = partial + y * y;

          if (next < bestLen2) {
            enumerate(k - 1, next);
          }

          visited = true;
        }
      }

      if (!visited) break;

      if (nearest - offset < lo && nearest + offset > hi) {
        break;
      }
    }
  }

  enumerate(m - 1, 0);

  return best;
}

/* -------------------------------------------------------------------------- */
/* Block transformations                                                      */
/* -------------------------------------------------------------------------- */

function applyBlockTransform(
  basis: Float64Array,
  transform: Float64Array,
  n: number,
  cur: number,
  m: number,
  M: Float64Array,
): void {
  const oldBasis = new Float64Array(m * n);
  const oldTransform = new Float64Array(m * n);

  for (let r = 0; r < m; r++) {
    const src = (cur + r) * n;
    const dst = r * n;

    for (let c = 0; c < n; c++) {
      oldBasis[dst + c] = basis[src + c];

      oldTransform[dst + c] = transform[src + c];
    }
  }

  for (let r = 0; r < m; r++) {
    const mo = r * m;

    for (let c = 0; c < n; c++) {
      let value = 0;

      for (let k = 0; k < m; k++) {
        value += M[mo + k] * oldBasis[k * n + c];
      }

      basis[(cur + r) * n + c] = value;
    }
  }

  for (let r = 0; r < m; r++) {
    const mo = r * m;

    for (let c = 0; c < n; c++) {
      let value = 0;

      for (let k = 0; k < m; k++) {
        value += M[mo + k] * oldTransform[k * n + c];
      }

      transform[(cur + r) * n + c] = value;
    }
  }
}

/**
 * Size-reduce rows after the newly fixed row.
 *
 * For each later row b_j:
 *
 *     b_j <- b_j - round(<b_j,b_i>/<b_i,b_i>) b_i
 *
 * The same row operation is applied to the accumulated transformation.
 *
 * This is essential for the usual Gauss/Minkowski representative and is
 * especially important in dimension 2.
 */
function sizeReduceAgainst(
  basis: Float64Array,
  transform: Float64Array,
  n: number,
  fixed: number,
): void {
  const fo = fixed * n;

  let fixedNorm2 = 0;

  for (let k = 0; k < n; k++) {
    const x = basis[fo + k];
    fixedNorm2 += x * x;
  }

  if (fixedNorm2 === 0) {
    throw new Error("Internal error: zero vector during size reduction");
  }

  for (let row = fixed + 1; row < n; row++) {
    const ro = row * n;

    let dot = 0;

    for (let k = 0; k < n; k++) {
      dot += basis[ro + k] * basis[fo + k];
    }

    /*
     * Use nearest integer. This gives the standard size-reduced
     * representative.
     */
    const q = Math.round(dot / fixedNorm2);

    if (q === 0) continue;

    for (let k = 0; k < n; k++) {
      basis[ro + k] -= q * basis[fo + k];
    }

    const to = row * n;

    for (let k = 0; k < n; k++) {
      transform[to + k] -= q * transform[fo + k];
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Main reduction                                                             */
/* -------------------------------------------------------------------------- */

/** row[target] += q · row[source], on the basis and the transformation. */
function addRow(
  basis: Float64Array,
  transform: Float64Array,
  n: number,
  target: number,
  source: number,
  q: number,
): void {
  for (let k = 0; k < n; k++) {
    basis[target * n + k] += q * basis[source * n + k];
    transform[target * n + k] += q * transform[source * n + k];
  }
}

function minkowskiReduce(
  basis: Float64Array,
  transform: Float64Array,
  n: number,
): void {
  // View over the working buffer (no copy): mutations to `basis` are visible.
  const B: Matrix = { rows: n, cols: n, data: basis };

  for (let cur = 0; cur < n; cur++) {
    const m = n - cur;

    const x = shortestExtending(gram(B).data, n, cur);

    // v and -v are equally short: keep the last row's sign, so det(transform) stays +1.
    if (m === 1 && x[cur] < 0) for (let j = 0; j < n; j++) x[j] = -x[j];

    if (m > 1) {
      const M = completeToUnimodular(x.slice(cur), m);
      applyBlockTransform(basis, transform, n, cur, m, M);
    }

    for (let j = 0; j < cur; j++) {
      if (x[j] !== 0) addRow(basis, transform, n, cur, j, x[j]);
    }

    // Keeps the open rows short, and with them the next enumeration.
    sizeReduceAgainst(basis, transform, n, cur);
  }
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

export function minkowski(input: Matrix): MinkowskiResult {
  if (input.rows !== input.cols) {
    throw new Error(
      `Minkowski reduction requires a square matrix, got ${input.rows}×${input.cols}`,
    );
  }

  const n = input.rows;

  if (n === 0) {
    return {
      basis: createMatrix(0, 0, new Float64Array(0)),
      transform: createMatrix(0, 0, new Float64Array(0)),
    };
  }

  if (Math.abs(determinant(input)) < 1e-9) {
    throw new Error("Minkowski reduction requires a full-rank lattice");
  }

  if (n === 1) {
    return {
      basis: createMatrix(1, 1, new Float64Array(input.data)),
      transform: createMatrix(1, 1, new Float64Array([1])),
    };
  }

  const basis = new Float64Array(input.data);

  const transform = new Float64Array(n * n);

  for (let i = 0; i < n; i++) {
    transform[i * n + i] = 1;
  }

  minkowskiReduce(basis, transform, n);

  return {
    basis: createMatrix(n, n, basis),
    transform: createMatrix(n, n, transform),
  };
}
