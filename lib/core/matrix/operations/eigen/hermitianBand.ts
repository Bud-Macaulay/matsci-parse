import { tridiagonalEigenvalues } from "./hermitian";

/** x · 2^e, in two steps so that 2^e itself cannot overflow or underflow. */
function scaleByPowerOfTwo(x: number, e: number): number {
  const half = Math.trunc(e / 2);

  return x * 2 ** half * 2 ** (e - half);
}

/** The lower bandwidth of an n×n interleaved (re, im) matrix: the largest
 * i − j with a non-zero entry at (i, j), j ≤ i. */
export function lowerBandwidth(a: Float64Array, n: number): number {
  let band = 0;

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i - band; j++) {
      const p = 2 * (i * n + j);
      if (a[p] !== 0 || a[p + 1] !== 0) {
        band = i - j;
        break;
      }
    }
  }

  return band;
}

/** Eigenvalues of a complex Hermitian band matrix (eigenvalues only, as
 * LAPACK's zhbtrd + QL): Givens rotations reduce the band to tridiagonal
 * form, each rotation's fill-in (one "bulge" outside the band) chased down to
 * the end (Schwarz's algorithm), then implicit QL. About 20·n²·b flops for
 * bandwidth b, against 16n³/3 for {@link hermitianEigenvalues}: faster when
 * b is below about n/4.
 * The bandwidth is found from `a` (a scan of the lower triangle, cheap next
 * to the reduction), so a wrong one cannot be passed.
 * @param a - n×n row-major, interleaved (re, im), as for
 *   hermitianEigenvalues. Only the lower triangle is read; `a` is not
 *   modified.
 * @param n - Matrix size.
 * @returns The n eigenvalues, ascending. */
export function hermitianBandEigenvalues(a: Float64Array, n: number): Float64Array {
  const kd = Math.max(1, lowerBandwidth(a, n));
  // Lower band storage, room for the bulge: B[r][t] = A[r][r - t], t < w
  const w = kd + 3;
  const B = new Float64Array(2 * n * w);

  let maxAbs = 0;

  for (let r = 0; r < n; r++) {
    for (let t = 0; t <= Math.min(kd, r); t++) {
      const src = 2 * (r * n + r - t);
      B[2 * (r * w + t)] = a[src];
      B[2 * (r * w + t) + 1] = t === 0 ? 0 : a[src + 1];
      maxAbs = Math.max(maxAbs, Math.abs(a[src]), t === 0 ? 0 : Math.abs(a[src + 1]));
    }
  }

  // Work on A / 2^exponent, entries below 1 in magnitude (exact), so that the
  // plain sums of squares below cannot overflow
  const exponent = maxAbs > 0 && Number.isFinite(maxAbs) ? Math.floor(Math.log2(maxAbs)) + 1 : 0;
  if (exponent !== 0) for (let i = 0; i < B.length; i++) B[i] = scaleByPowerOfTwo(B[i], -exponent);

  const at = (r: number, c: number) => 2 * (r * w + r - c);

  /** A ← G A Gᴴ with G = [[c, s], [−s̄, c]] on (p, p + 1), chosen to zero
   * A[p + 1][k] against A[p][k]. */
  const rotate = (p: number, k: number): void => {
    const q = p + 1;
    const fi = at(p, k);
    const gi = at(q, k);
    const fr = B[fi];
    const fm = B[fi + 1];
    const gr = B[gi];
    const gm = B[gi + 1];

    if (gr === 0 && gm === 0) return;

    const f2 = fr * fr + fm * fm;
    const fa = Math.sqrt(f2);
    const r = Math.sqrt(f2 + gr * gr + gm * gm);

    // both below ~1e-154 of the largest entry (their squares underflow): negligible
    if (r === 0) {
      B[gi] = 0;
      B[gi + 1] = 0;
      return;
    }

    const c = fa / r;
    // s = phase(f)·ḡ / r (phase(f) = 1 when f = 0)
    const ur = fa > 0 ? fr / fa : 1;
    const ui = fa > 0 ? fm / fa : 0;
    const sr = (ur * gr + ui * gm) / r;
    const si = (ui * gr - ur * gm) / r;

    // rows p and q, columns to the left: x' = c x + s y, y' = −s̄ x + c y
    for (let j = Math.max(0, p - kd - 1); j < p; j++) {
      const xi = at(p, j);
      const yi = at(q, j);
      const xr = B[xi];
      const xm = B[xi + 1];
      const yr = B[yi];
      const ym = B[yi + 1];
      B[xi] = c * xr + sr * yr - si * ym;
      B[xi + 1] = c * xm + sr * ym + si * yr;
      B[yi] = c * yr - sr * xr - si * xm;
      B[yi + 1] = c * ym - sr * xm + si * xr;
    }

    // the 2×2 block: G [[app, āqp], [aqp, aqq]] Gᴴ
    const pp = at(p, p);
    const qq = at(q, q);
    const qp = at(q, p);
    const app = B[pp];
    const aqq = B[qq];
    const ar = B[qp];
    const am = B[qp + 1];
    const re = sr * ar - si * am; // Re(s·aqp)
    const s2 = sr * sr + si * si;
    B[pp] = c * c * app + 2 * c * re + s2 * aqq;
    B[qq] = s2 * app - 2 * c * re + c * c * aqq;
    // c·s̄·(aqq − app) + c²·aqp − s̄²·āqp
    const dr = c * (aqq - app);
    const s2r = sr * sr - si * si;
    const s2i = -2 * sr * si; // s̄²
    B[qp] = dr * sr + c * c * ar - (s2r * ar + s2i * am);
    B[qp + 1] = -dr * si + c * c * am - (s2i * ar - s2r * am);

    // columns p and q, rows below: x' = c x + s̄ y, y' = −s x + c y
    for (let i = q + 1; i <= Math.min(n - 1, q + kd + 1); i++) {
      const xi = at(i, p);
      const yi = at(i, q);
      const xr = B[xi];
      const xm = B[xi + 1];
      const yr = B[yi];
      const ym = B[yi + 1];
      B[xi] = c * xr + sr * yr + si * ym;
      B[xi + 1] = c * xm + sr * ym - si * yr;
      B[yi] = c * yr - sr * xr + si * xm;
      B[yi + 1] = c * ym - sr * xm - si * xr;
    }

    B[gi] = 0;
    B[gi + 1] = 0;
  };

  for (let k = 0; k < n - 2; k++) {
    for (let i = Math.min(k + kd, n - 1); i >= k + 2; i--) {
      rotate(i - 1, k);
      // its bulge at (i + kd, i − 1), chased down the band
      for (let row = i + kd, col = i - 1; row < n; col = row - 1, row += kd) {
        rotate(row - 1, col);
      }
    }
  }

  const d = new Float64Array(n);
  const e = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    d[i] = B[at(i, i)];
    if (i + 1 < n) e[i] = Math.hypot(B[at(i + 1, i)], B[at(i + 1, i) + 1]);
  }

  tridiagonalEigenvalues(d, e);
  d.sort();
  if (exponent !== 0) for (let i = 0; i < n; i++) d[i] = scaleByPowerOfTwo(d[i], exponent);

  return d;
}
