import { createMatrix, type Matrix } from "../matrix";
import { determinant } from "./determinant";

/**
 * Canonical form of the integer lattice spanned by the rows of a
 * non-singular 3x3 integer matrix: the unique lower-triangular
 * `[[a,0,0],[b,c,0],[d,e,f]]` with a, c, f > 0, 0 <= b, d < a and
 * 0 <= e < c, reached by unimodular row operations. Two matrices span the
 * same lattice exactly when their forms are equal.
 *
 * @param M - Non-singular integer matrix (rows = lattice vectors).
 * @returns The Hermite normal form.
 */
export function hermiteNormalForm(M: Matrix): Matrix {
  if (M.rows !== 3 || M.cols !== 3) {
    throw new Error("hermiteNormalForm: expected a 3x3 matrix");
  }
  if (Math.abs(determinant(M)) < 0.5) {
    throw new Error("hermiteNormalForm: singular matrix");
  }
  // Unimodular row operations, in place on a row-major copy.
  const H = Array.from(M.data, Math.round);
  const at = (i: number, j: number) => H[3 * i + j]!;
  /** Row t += k * row s. */
  const addScaledRow = (t: number, s: number, k: number) => {
    for (let j = 0; j < 3; j++) H[3 * t + j] = at(t, j) + k * at(s, j);
  };
  const swapRows = (i: number, j: number) => {
    for (let c = 0; c < 3; c++)
      [H[3 * i + c], H[3 * j + c]] = [at(j, c), at(i, c)];
  };

  // 1. Triangularize, right to left: for pivot p, run Euclid over rows
  //    0..p in column p until only row p is non-zero there.
  for (let p = 2; p >= 0; p--) {
    for (;;) {
      let best = -1;
      let others = false;
      for (let i = 0; i <= p; i++) {
        if (at(i, p) === 0) continue;
        if (i < p) others = true;
        if (best === -1 || Math.abs(at(i, p)) < Math.abs(at(best, p))) best = i;
      }
      if (!others) break;
      // Smallest non-zero entry becomes the pivot...
      if (best !== p) swapRows(best, p);
      // ...and the rows above keep only their remainder.
      for (let i = 0; i < p; i++) {
        const k = Math.trunc(at(i, p) / at(p, p));
        if (k !== 0) addScaledRow(i, p, -k);
      }
    }
    // 2. Positive pivot.
    if (at(p, p) < 0) addScaledRow(p, p, -2);
  }

  // 3. Reduce off-diagonals modulo their column's pivot: e mod c first
  //    (it also shifts d), then d and b mod a.
  for (const [i, col] of [
    [2, 1],
    [2, 0],
    [1, 0],
  ] as const) {
    const k = Math.floor(at(i, col) / at(col, col));
    if (k !== 0) addScaledRow(i, col, -k);
  }
  return createMatrix(
    3,
    3,
    H.map((v) => v + 0),
  ); // + 0 turns -0 into 0
}

/**
 * Every superlattice of index n of a 3D lattice, as Hermite normal forms
 * (see {@link hermiteNormalForm}). There are 1, 7, 13, 35, 31, 91, ... of
 * them for n = 1, 2, 3, 4, 5, 6, ... (OEIS A001001).
 *
 * @param n - Index (supercell volume in parent cells), n >= 1.
 * @returns All distinct HNF matrices with determinant n.
 */
export function hermiteNormalForms(n: number): Matrix[] {
  if (!Number.isInteger(n) || n < 1) {
    throw new Error("hermiteNormalForms: n must be a positive integer");
  }
  const out: Matrix[] = [];
  for (let a = 1; a <= n; a++) {
    if (n % a) continue;
    for (let c = 1; c <= n / a; c++) {
      if ((n / a) % c) continue;
      const f = n / a / c;
      for (let b = 0; b < a; b++)
        for (let d = 0; d < a; d++)
          for (let e = 0; e < c; e++)
            out.push(createMatrix(3, 3, [a, 0, 0, b, c, 0, d, e, f]));
    }
  }
  return out;
}
