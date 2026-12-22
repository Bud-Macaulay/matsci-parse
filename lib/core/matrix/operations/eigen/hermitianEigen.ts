// Eigenvalues and eigenvectors of a complex Hermitian matrix, as LAPACK's zheev:
// Householder reduction to a real symmetric tridiagonal matrix, implicit QL,
// back-transformation.

/** The result of {@link hermitianEigen}. */
export interface HermitianEigen {
  /** All n eigenvalues, ascending. */
  values: Float64Array;
  /** Unit eigenvectors as columns, in the order of `values`: n×nvec row-major,
   * interleaved (re, im), so component i of vector k is at `2(i·nvec + k)`. */
  vectors: Float64Array;
}

/** Scratch for hermitianEigen, grown on demand (the results are always fresh arrays). */
let eAr = new Float64Array(0),
  eAi = new Float64Array(0),
  eZ = new Float64Array(0);
let eVr = new Float64Array(0),
  eVi = new Float64Array(0),
  eTau = new Float64Array(0);
let eP = new Float64Array(0),
  ePi = new Float64Array(0);

/** Eigen-decomposition of a complex Hermitian matrix, as numpy.linalg.eigh:
 * eigenvalues ascending, with unit eigenvectors. The phase of each eigenvector
 * is arbitrary, and so is the basis within a degenerate eigenspace. O(n³). For
 * the eigenvalues alone, {@link hermitianEigenvalues} is faster; for a real
 * matrix, use {@link eigh}.
 * @param a - n×n row-major, interleaved (re, im): `a[2(i·n + j)]` and
 *   `a[2(i·n + j) + 1]`. Averaged with its conjugate transpose, so rounding
 *   noise in it does no harm; not modified.
 * @param n - Matrix size.
 * @param nvec - How many eigenvectors to form, those of the lowest
 *   eigenvalues. Default all.
 * @returns All eigenvalues, and the `nvec` lowest eigenvectors.
 * @throws If `a` does not have 2n² entries, or the QL iteration does not
 *   converge. */
export function hermitianEigen(
  a: Float64Array,
  n: number,
  nvec = n,
): HermitianEigen {
  if (a.length !== 2 * n * n)
    throw new Error(
      `hermitianEigen: expected ${2 * n * n} entries for n = ${n}, got ${a.length}`,
    );
  if (eAr.length < n * n) {
    eAr = new Float64Array(n * n);
    eAi = new Float64Array(n * n);
    eZ = new Float64Array(n * n);
  }
  if (eVr.length < n * n) {
    eVr = new Float64Array(n * n);
    eVi = new Float64Array(n * n);
  }
  if (eTau.length < n) {
    eTau = new Float64Array(n);
    eP = new Float64Array(n);
    ePi = new Float64Array(n);
  }
  const Ar = eAr,
    Ai = eAi,
    pr = eP,
    pi = ePi,
    tauK = eTau;
  // separate, symmetrised copies
  for (let i = 0; i < n; i++) {
    Ar[i * n + i] = a[2 * (i * n + i)];
    Ai[i * n + i] = 0;
    for (let j = 0; j < i; j++) {
      const re = 0.5 * (a[2 * (i * n + j)] + a[2 * (j * n + i)]);
      const im = 0.5 * (a[2 * (i * n + j) + 1] - a[2 * (j * n + i) + 1]);
      Ar[i * n + j] = re;
      Ai[i * n + j] = im;
      Ar[j * n + i] = re;
      Ai[j * n + i] = -im;
    }
  }
  // reflector k is H_k = I - tau_k v_k v_k^H with v_k in row k of (eVr, eVi), entries k+1..n-1;
  // A = Q T Q^H with Q = H_0 H_1 ... H_{n-3}
  for (let k = 0; k < n - 2; k++) {
    const vo = k * n;
    const vr = eVr,
      vi = eVi;
    tauK[k] = 0;
    // x = A[k+1.., k]; v = x - alpha e1 with alpha = -phase(x0) |x|
    let nrm2 = 0;
    for (let i = k + 1; i < n; i++)
      nrm2 += Ar[i * n + k] ** 2 + Ai[i * n + k] ** 2;
    const x0r = Ar[(k + 1) * n + k],
      x0i = Ai[(k + 1) * n + k];
    const r0 = Math.hypot(x0r, x0i);
    const nrm = Math.sqrt(nrm2);
    if (nrm2 === 0 || nrm - r0 <= 1e-300) continue; // already tridiagonal in this column
    const phr = r0 > 0 ? x0r / r0 : 1,
      phi = r0 > 0 ? x0i / r0 : 0;
    for (let i = k + 1; i < n; i++) {
      vr[vo + i] = Ar[i * n + k];
      vi[vo + i] = Ai[i * n + k];
    }
    vr[vo + k + 1] += phr * nrm;
    vi[vo + k + 1] += phi * nrm;
    const tau = 1 / (nrm * (nrm + r0)); // 2 / |v|^2
    tauK[k] = tau;
    // p = tau S v on the trailing block S = A[k+1.., k+1..]
    for (let i = k + 1; i < n; i++) {
      let sr = 0,
        si = 0;
      const o = i * n;
      for (let j = k + 1; j < n; j++) {
        const ar = Ar[o + j],
          ai = Ai[o + j],
          wr = vr[vo + j],
          wi = vi[vo + j];
        sr += ar * wr - ai * wi;
        si += ar * wi + ai * wr;
      }
      pr[i] = tau * sr;
      pi[i] = tau * si;
    }
    // K = tau/2 v^H p (real for Hermitian S); q = p - K v; S -= v q^H + q v^H
    let kr = 0;
    for (let i = k + 1; i < n; i++)
      kr += vr[vo + i] * pr[i] + vi[vo + i] * pi[i];
    kr *= 0.5 * tau;
    for (let i = k + 1; i < n; i++) {
      pr[i] -= kr * vr[vo + i];
      pi[i] -= kr * vi[vo + i];
    }
    for (let i = k + 1; i < n; i++) {
      const o = i * n,
        vir = vr[vo + i],
        vii = vi[vo + i],
        pir = pr[i],
        pii = pi[i];
      for (let j = k + 1; j < n; j++) {
        // v_i conj(q_j) + q_i conj(v_j)
        const vjr = vr[vo + j],
          vji = vi[vo + j],
          qjr = pr[j],
          qji = pi[j];
        Ar[o + j] -= vir * qjr + vii * qji + pir * vjr + pii * vji;
        Ai[o + j] -= vii * qjr - vir * qji + pii * vjr - pir * vji;
      }
    }
    // column k / row k become alpha e1
    Ar[(k + 1) * n + k] = -phr * nrm;
    Ai[(k + 1) * n + k] = -phi * nrm;
    Ar[k * n + k + 1] = -phr * nrm;
    Ai[k * n + k + 1] = phi * nrm;
    for (let i = k + 2; i < n; i++) {
      Ar[i * n + k] = Ai[i * n + k] = Ar[k * n + i] = Ai[k * n + i] = 0;
    }
  }
  // T is Hermitian tridiagonal; D = diag(delta) makes it real: T = D T' D^H, T'_{k+1,k} = |c_k|
  const d = new Float64Array(n),
    e = new Float64Array(n);
  const dr = new Float64Array(n),
    di = new Float64Array(n);
  dr[0] = 1;
  for (let k = 0; k < n; k++) d[k] = Ar[k * n + k];
  for (let k = 0; k < n - 1; k++) {
    const cr = Ar[(k + 1) * n + k],
      ci = Ai[(k + 1) * n + k];
    const c = Math.hypot(cr, ci);
    e[k] = c;
    if (c > 0) {
      dr[k + 1] = (dr[k] * cr - di[k] * ci) / c;
      di[k + 1] = (dr[k] * ci + di[k] * cr) / c;
    } else {
      dr[k + 1] = dr[k];
      di[k + 1] = di[k];
    }
  }
  const z = eZ;
  z.fill(0, 0, n * n);
  for (let i = 0; i < n; i++) z[i * n + i] = 1;
  tql2(d, e, z, n);
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (i, j) => d[i] - d[j],
  );
  const values = Float64Array.from(order, (i) => d[i]);
  // eigenvectors of A: Q D z for the nvec lowest, column-major while the reflectors are applied
  const nv = Math.min(nvec, n);
  const Xr = new Float64Array(n * nv),
    Xi = new Float64Array(n * nv);
  for (let c = 0; c < nv; c++) {
    const col = order[c],
      o = c * n;
    for (let r = 0; r < n; r++) {
      const zz = z[col * n + r];
      Xr[o + r] = dr[r] * zz;
      Xi[o + r] = di[r] * zz;
    }
  }
  for (let k = n - 3; k >= 0; k--) {
    const tau = tauK[k];
    if (tau === 0) continue;
    const vo = k * n;
    for (let c = 0; c < nv; c++) {
      const o = c * n;
      // x -= tau v (v^H x)
      let sr = 0,
        si = 0;
      for (let i = k + 1; i < n; i++) {
        const wr = eVr[vo + i],
          wi = eVi[vo + i],
          xr = Xr[o + i],
          xi = Xi[o + i];
        sr += wr * xr + wi * xi;
        si += wr * xi - wi * xr;
      }
      sr *= tau;
      si *= tau;
      for (let i = k + 1; i < n; i++) {
        const wr = eVr[vo + i],
          wi = eVi[vo + i];
        Xr[o + i] -= wr * sr - wi * si;
        Xi[o + i] -= wr * si + wi * sr;
      }
    }
  }
  // n x nv, interleaved complex, row-major (column c of eigenvector order)
  const vectors = new Float64Array(2 * n * nv);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < nv; c++) {
      vectors[2 * (r * nv + c)] = Xr[c * n + r];
      vectors[2 * (r * nv + c) + 1] = Xi[c * n + r];
    }
  return { values, vectors };
}

/**
 * Implicit QL with Wilkinson shifts on a real symmetric tridiagonal matrix
 * (diagonal d, off-diagonal e[i] between i and i+1), accumulating the
 * rotations into z, which is stored transposed (eigenvector j is row j,
 * z[j n + k]) so each rotation touches two contiguous rows. d gets the
 * eigenvalues.
 */
function tql2(
  d: Float64Array,
  e: Float64Array,
  z: Float64Array,
  n: number,
): void {
  e[n - 1] = 0;
  for (let l = 0; l < n; l++) {
    let iter = 0;
    let m: number;
    do {
      for (m = l; m < n - 1; m++) {
        const dd = Math.abs(d[m]) + Math.abs(d[m + 1]);
        if (Math.abs(e[m]) <= Number.EPSILON * dd) break;
      }
      if (m !== l) {
        if (iter++ === 100) throw new Error("hermitianEigen: no convergence");
        let g = (d[l + 1] - d[l]) / (2 * e[l]);
        let r = Math.sqrt(g * g + 1);
        g = d[m] - d[l] + e[l] / (g + (g >= 0 ? Math.abs(r) : -Math.abs(r)));
        let s = 1,
          c = 1,
          p = 0;
        let i: number;
        for (i = m - 1; i >= l; i--) {
          let f = s * e[i];
          const b = c * e[i];
          e[i + 1] = r = Math.sqrt(f * f + g * g);
          if (r === 0) {
            d[i + 1] -= p;
            e[m] = 0;
            break;
          }
          s = f / r;
          c = g / r;
          g = d[i + 1] - p;
          r = (d[i] - g) * s + 2 * c * b;
          d[i + 1] = g + (p = s * r);
          g = c * r - b;
          // eigenvector columns i and i + 1 are rows of the transposed z: contiguous
          const zi = i * n,
            zj = zi + n;
          for (let k = 0; k < n; k++) {
            f = z[zj + k];
            z[zj + k] = s * z[zi + k] + c * f;
            z[zi + k] = c * z[zi + k] - s * f;
          }
        }
        if (r === 0 && i >= l) continue;
        d[l] -= p;
        e[l] = g;
        e[m] = 0;
      }
    } while (m !== l);
  }
}
