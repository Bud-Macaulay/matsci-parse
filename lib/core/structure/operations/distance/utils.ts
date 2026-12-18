/** A 3-component vector. */
export type Vec3 = Float64Array;

// TODO: these are sort of generic geometry utils
// perhaps they would be better served higher up.

/** Wrap a fractional displacement per component into [-0.5, 0.5].
 *
 * NOTE: this is only the true nearest image for near-orthogonal cells. For
 * skewed cells the shortest image can differ (off-diagonal metric coupling);
 * use {@link micDisplacement} with the metric tensor when lengths matter. */
export function minimumImage(df: Vec3): Float64Array {
  return new Float64Array([
    df[0] - Math.round(df[0]),
    df[1] - Math.round(df[1]),
    df[2] - Math.round(df[2]),
  ]);
}
/** Squared distance from a minimum-image vector using the metric tensor G. */
export function distanceSquared(mic: Vec3, G: Float64Array): number {
  const x = mic[0],
    y = mic[1],
    z = mic[2];

  return (
    x * (G[0] * x + G[1] * y + G[2] * z) +
    y * (G[3] * x + G[4] * y + G[5] * z) +
    z * (G[6] * x + G[7] * y + G[8] * z)
  );
}

/** Lengths |b*_k| of the reciprocal vectors (no 2π) from the metric tensor
 * G = B·Bᵀ: the square roots of the diagonal of G⁻¹. They bound the image
 * search in {@link micDistanceSquared}; compute them once per lattice when
 * calling that in a loop. */
export function reciprocalNormsFromMetric(G: ArrayLike<number>): [number, number, number] {
  const c00 = G[4] * G[8] - G[5] * G[7];
  const c11 = G[0] * G[8] - G[2] * G[6];
  const c22 = G[0] * G[4] - G[1] * G[3];
  const det = G[0] * c00 + G[1] * (G[5] * G[6] - G[3] * G[8]) + G[2] * (G[3] * G[7] - G[4] * G[6]);
  return [Math.sqrt(c00 / det), Math.sqrt(c11 / det), Math.sqrt(c22 / det)];
}

/**
 * Minimum-image search, exact for any cell however skewed. Writes the
 * shortest fractional image of (d0, d1, d2) into `out` (if given) and
 * returns its squared length.
 *
 * Wrap per component first: w = d − round(d), of length R. The shortest
 * image v = w + n is no longer than R, and a vector of length ≤ R has
 * fractional components |v_k| ≤ R·|b*_k|. So n_k only needs to run over
 * [−R·|b*_k| − w_k, R·|b*_k| − w_k], which always contains 0. For reduced
 * cells that is at most the 27 images around w; strongly sheared cells
 * need more, and a fixed ±1 search returns too long a vector there.
 */
function shortestImage(
  d0: number,
  d1: number,
  d2: number,
  G: ArrayLike<number>,
  recip: ArrayLike<number>,
  out?: Float64Array,
): number {
  const w0 = d0 - Math.round(d0);
  const w1 = d1 - Math.round(d1);
  const w2 = d2 - Math.round(d2);
  const lengthSq = (x: number, y: number, z: number) =>
    x * (G[0] * x + G[1] * y + G[2] * z) +
    y * (G[3] * x + G[4] * y + G[5] * z) +
    z * (G[6] * x + G[7] * y + G[8] * z);

  let best = lengthSq(w0, w1, w2);
  let b0 = w0, b1 = w1, b2 = w2;
  const R = Math.sqrt(best);
  const slack = 1e-9; // round-off on the bounds
  const lo = (k: number, w: number) => Math.ceil(-R * recip[k] - w - slack);
  const hi = (k: number, w: number) => Math.floor(R * recip[k] - w + slack);
  for (let i = lo(0, w0); i <= hi(0, w0); i++) {
    for (let j = lo(1, w1); j <= hi(1, w1); j++) {
      for (let k = lo(2, w2); k <= hi(2, w2); k++) {
        if (i === 0 && j === 0 && k === 0) continue;
        const q = lengthSq(w0 + i, w1 + j, w2 + k);
        if (q < best) {
          best = q;
          b0 = w0 + i;
          b1 = w1 + j;
          b2 = w2 + k;
        }
      }
    }
  }
  if (out) {
    out[0] = b0;
    out[1] = b1;
    out[2] = b2;
  }
  return best;
}

/** Squared length of the shortest periodic image of the fractional
 * displacement (d0, d1, d2), for the metric tensor G (row-major 3×3).
 * Allocation-free; pass `recip` = {@link reciprocalNormsFromMetric}(G) in loops. */
export function micDistanceSquared(
  d0: number,
  d1: number,
  d2: number,
  G: ArrayLike<number>,
  recip: ArrayLike<number> = reciprocalNormsFromMetric(G),
): number {
  return shortestImage(d0, d1, d2, G, recip);
}

/** The shortest periodic image of the fractional displacement df, for the
 * metric tensor G (row-major 3×3). Returns a fractional displacement. */
export function micDisplacement(
  df: Vec3,
  G: Float64Array,
  recip: ArrayLike<number> = reciprocalNormsFromMetric(G),
): Float64Array {
  const out = new Float64Array(3);
  shortestImage(df[0], df[1], df[2], G, recip, out);
  return out;
}
