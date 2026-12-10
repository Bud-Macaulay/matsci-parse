// Eigenvalues of a complex Hermitian matrix, as LAPACK's zheev: Householder
// reduction to a real symmetric tridiagonal matrix, then implicit QL
// (eigenvalues only). Moved from the tgkp app.

/** Eigenvalues of a complex Hermitian matrix (eigenvalues only, as LAPACK's
 * zheev with jobz = "N"): Householder reduction to a real symmetric
 * tridiagonal matrix, then implicit QL. O(n³), about 16n³/3 flops.
 * @param a - n×n row-major, interleaved (re, im): `a[2(i·n + j)]` and
 *   `a[2(i·n + j) + 1]`. Only the lower triangle (column ≤ row) is read, and
 *   `a` is overwritten.
 * @param n - Matrix size.
 * @returns The n eigenvalues, ascending.
 * @throws If the QL iteration does not converge. */
export function hermitianEigenvalues(a: Float64Array, n: number): Float64Array {
  const d = new Float64Array(n);
  const e = new Float64Array(n); // e[k] couples k and k+1
  const v = new Float64Array(2 * n);
  const w = new Float64Array(2 * n);
  const at = (i: number, j: number) => 2 * (i * n + j);

  for (let k = 0; k < n - 2; k++) {
    // x = column k below the diagonal; reflect it onto -phase(x0)·|x|·e1
    let norm2 = 0;
    for (let i = k + 1; i < n; i++) norm2 += a[at(i, k)] ** 2 + a[at(i, k) + 1] ** 2;
    const x0r = a[at(k + 1, k)];
    const x0i = a[at(k + 1, k) + 1];
    const x0 = Math.hypot(x0r, x0i);
    d[k] = a[at(k, k)];
    if (norm2 - x0 * x0 <= 0) {
      e[k] = x0; // already tridiagonal here; the phase of e is irrelevant
      continue;
    }
    const alpha = Math.sqrt(norm2);
    e[k] = alpha;
    // v = x + phase(x0)·alpha·e1, H = I - tau v v^H
    for (let i = k + 1; i < n; i++) {
      v[2 * i] = a[at(i, k)];
      v[2 * i + 1] = a[at(i, k) + 1];
    }
    const pr = x0 > 0 ? x0r / x0 : 1;
    const pi = x0 > 0 ? x0i / x0 : 0;
    v[2 * (k + 1)] += pr * alpha;
    v[2 * (k + 1) + 1] += pi * alpha;
    let vv = 0;
    for (let i = k + 1; i < n; i++) vv += v[2 * i] ** 2 + v[2 * i + 1] ** 2;
    const tau = 2 / vv;

    // w = tau·A·v over the trailing block, each lower element read once
    w.fill(0, 2 * (k + 1));
    for (let i = k + 1; i < n; i++) {
      const vir = v[2 * i];
      const vii = v[2 * i + 1];
      let sr = 0;
      let si = 0;
      let p = at(i, k + 1);
      for (let j = k + 1; j < i; j++, p += 2) {
        const lr = a[p];
        const li = a[p + 1];
        // A[i][j] = L, A[j][i] = conj(L)
        sr += lr * v[2 * j] - li * v[2 * j + 1];
        si += lr * v[2 * j + 1] + li * v[2 * j];
        w[2 * j] += lr * vir + li * vii;
        w[2 * j + 1] += lr * vii - li * vir;
      }
      const dr = a[p]; // diagonal (real)
      w[2 * i] += sr + dr * vir;
      w[2 * i + 1] += si + dr * vii;
    }
    // w = tau·w - (tau²/2)(v^H w) v
    let kr = 0;
    let ki = 0;
    for (let i = k + 1; i < n; i++) {
      w[2 * i] *= tau;
      w[2 * i + 1] *= tau;
      kr += v[2 * i] * w[2 * i] + v[2 * i + 1] * w[2 * i + 1];
      ki += v[2 * i] * w[2 * i + 1] - v[2 * i + 1] * w[2 * i];
    }
    kr *= tau / 2;
    ki *= tau / 2;
    for (let i = k + 1; i < n; i++) {
      const vr = v[2 * i];
      const vi = v[2 * i + 1];
      w[2 * i] -= kr * vr - ki * vi;
      w[2 * i + 1] -= kr * vi + ki * vr;
    }
    // A -= v w^H + w v^H (lower triangle)
    for (let i = k + 1; i < n; i++) {
      const vr = v[2 * i];
      const vi = v[2 * i + 1];
      const wr = w[2 * i];
      const wi = w[2 * i + 1];
      let p = at(i, k + 1);
      for (let j = k + 1; j <= i; j++, p += 2) {
        const vjr = v[2 * j];
        const vji = v[2 * j + 1];
        const wjr = w[2 * j];
        const wji = w[2 * j + 1];
        a[p] -= vr * wjr + vi * wji + wr * vjr + wi * vji;
        a[p + 1] -= vi * wjr - vr * wji + wi * vjr - wr * vji;
      }
    }
  }
  if (n >= 2) {
    d[n - 2] = a[at(n - 2, n - 2)];
    e[n - 2] = Math.hypot(a[at(n - 1, n - 2)], a[at(n - 1, n - 2) + 1]);
  }
  if (n >= 1) d[n - 1] = a[at(n - 1, n - 1)];

  tridiagonalEigenvalues(d, e);
  return d.sort();
}

/** Eigenvalues of a real symmetric tridiagonal matrix by implicit QL with
 * Wilkinson shifts (Numerical Recipes tqli, eigenvalues only).
 * @param d - The diagonal; overwritten with the eigenvalues (not sorted).
 * @param e - The off-diagonal, `e[k]` coupling k and k + 1 (`e[n - 1]` is
 *   ignored); destroyed.
 * @throws If an eigenvalue does not converge in 60 iterations. */
export function tridiagonalEigenvalues(d: Float64Array, e: Float64Array): void {
  const n = d.length;
  if (n) e[n - 1] = 0;
  for (let l = 0; l < n; l++) {
    for (let iter = 0; ; iter++) {
      let m = l;
      while (m < n - 1 && Math.abs(e[m]) > Number.EPSILON * (Math.abs(d[m]) + Math.abs(d[m + 1]))) m++;
      if (m === l) break;
      if (iter === 60) throw new Error("tridiagonalEigenvalues: no convergence");
      let g = (d[l + 1] - d[l]) / (2 * e[l]);
      let r = Math.hypot(g, 1);
      g = d[m] - d[l] + e[l] / (g + (g >= 0 ? r : -r));
      let s = 1;
      let c = 1;
      let p = 0;
      let i = m - 1;
      for (; i >= l; i--) {
        const f = s * e[i];
        const b = c * e[i];
        r = Math.hypot(f, g);
        e[i + 1] = r;
        if (r === 0) {
          d[i + 1] -= p;
          e[m] = 0;
          break;
        }
        s = f / r;
        c = g / r;
        g = d[i + 1] - p;
        r = (d[i] - g) * s + 2 * c * b;
        p = s * r;
        d[i + 1] = g + p;
        g = c * r - b;
      }
      if (r === 0 && i >= l) continue;
      d[l] -= p;
      e[l] = g;
      e[m] = 0;
    }
  }
}
