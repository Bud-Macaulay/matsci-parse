/**
 * Geometry for point-group detection: small vector helpers, a 3×3
 * symmetric eigensolver, the operation matrices, a spatial-hash test of
 * "does this operation map the atoms onto themselves", and naming an
 * operation from its matrix.
 *
 * Matrices are row-major 3×3 arrays acting on column vectors: y = M·x.
 */
import {
  rotationMatrix,
  rotoreflectionMatrix,
} from "../../../../data/symmetry/pointGroups";

export type Vec3 = [number, number, number];
/** Row-major 3×3. */
export type Mat3 = number[];

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: ArrayLike<number>) => Math.sqrt(dot(a, a));
export const cross = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const sub = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
export const scale = (a: ArrayLike<number>, s: number): Vec3 => [
  a[0] * s,
  a[1] * s,
  a[2] * s,
];
export function unit(a: ArrayLike<number>): Vec3 | null {
  const n = norm(a);
  return n > 1e-8 ? scale(a, 1 / n) : null;
}

export function apply(M: Mat3, x: ArrayLike<number>): Vec3 {
  return [
    M[0] * x[0] + M[1] * x[1] + M[2] * x[2],
    M[3] * x[0] + M[4] * x[1] + M[5] * x[2],
    M[6] * x[0] + M[7] * x[1] + M[8] * x[2],
  ];
}

export function multiply(A: Mat3, B: Mat3): Mat3 {
  const C = new Array<number>(9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      C[3 * i + j] =
        A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j];
  return C;
}

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const INVERSION: Mat3 = [-1, 0, 0, 0, -1, 0, 0, 0, -1];

/** Proper rotation by 2π/n about `axis`. */
export const rotation = (axis: Vec3, n: number): Mat3 =>
  rotationMatrix(axis, (2 * Math.PI) / n).flat();
/** Improper rotation S_n: rotation by 2π/n about `axis`, then reflection through the plane ⟂ axis. */
export const improper = (axis: Vec3, n: number): Mat3 =>
  rotoreflectionMatrix(axis, (2 * Math.PI) / n).flat();
/** Reflection through the plane with normal `normal`. */
export const reflection = (normal: Vec3): Mat3 =>
  rotoreflectionMatrix(normal, 0).flat();

/** Eigenvalues (ascending) and unit eigenvectors of a symmetric 3×3 matrix,
 * by cyclic Jacobi rotations. */
export function symmetricEigen(A: Mat3): { values: number[]; vectors: Vec3[] } {
  const a = A.slice();
  const v = IDENTITY.slice();
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = a[1] * a[1] + a[2] * a[2] + a[5] * a[5];
    if (off < 1e-30 * (a[0] * a[0] + a[4] * a[4] + a[8] * a[8] + 1e-300)) break;
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      const apq = a[3 * p + q];
      if (Math.abs(apq) < 1e-300) continue;
      const theta = (a[3 * q + q] - a[3 * p + p]) / (2 * apq);
      const t =
        Math.sign(theta || 1) /
        (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        // columns p, q of a, then rows p, q (a ← Jᵀ·a·J), and of v (v ← v·J)
        const akp = a[3 * k + p],
          akq = a[3 * k + q];
        a[3 * k + p] = c * akp - s * akq;
        a[3 * k + q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[3 * p + k],
          aqk = a[3 * q + k];
        a[3 * p + k] = c * apk - s * aqk;
        a[3 * q + k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[3 * k + p],
          vkq = v[3 * k + q];
        v[3 * k + p] = c * vkp - s * vkq;
        v[3 * k + q] = s * vkp + c * vkq;
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[4 * i] - a[4 * j]);
  return {
    values: order.map((i) => a[4 * i]),
    vectors: order.map((i) => [v[i], v[3 + i], v[6 + i]] as Vec3),
  };
}

/**
 * Tests whether an operation maps a labelled point set onto itself: every
 * point must land within `tol` of a point with the same label. Points are
 * hashed into cubes of side `tol`, so each test is O(n).
 */
export class SymmetryTester {
  private readonly grid = new Map<number, number[]>();

  constructor(
    readonly points: readonly Vec3[],
    readonly labels: readonly string[],
    readonly tol: number,
  ) {
    points.forEach((p, i) => {
      const key = this.key(p);
      const bucket = this.grid.get(key);
      if (bucket) bucket.push(i);
      else this.grid.set(key, [i]);
    });
  }

  /** Hash of the grid cube holding p, offset by (di, dj, dk). Different
   * cubes may collide; that only costs an extra distance check. */
  private key(p: ArrayLike<number>, di = 0, dj = 0, dk = 0): number {
    const i = Math.floor(p[0] / this.tol) + di;
    const j = Math.floor(p[1] / this.tol) + dj;
    const k = Math.floor(p[2] / this.tol) + dk;
    return ((i * 73856093) ^ (j * 19349663) ^ (k * 83492791)) | 0;
  }

  /** Points with label `label` within tol of y, nearest first. */
  private matches(y: Vec3, label: string): number[] {
    const tol2 = this.tol * this.tol;
    const found: { j: number; d: number }[] = [];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (let dk = -1; dk <= 1; dk++)
          for (const j of this.grid.get(this.key(y, di, dj, dk)) ?? []) {
            if (this.labels[j] !== label) continue;
            const p = this.points[j];
            const d =
              (p[0] - y[0]) ** 2 + (p[1] - y[1]) ** 2 + (p[2] - y[2]) ** 2;
            // Colliding hash cells can list a point twice; keep it once.
            if (d <= tol2 && !found.some((f) => f.j === j))
              found.push({ j, d });
          }
    return found.sort((a, b) => a.d - b.d).map((f) => f.j);
  }

  /** The permutation the operation induces (atom i → atom perm[i]), or
   * null if it is not a symmetry. Each image takes its nearest atom; only
   * if two images want the same atom (atoms closer than 2·tol) is the
   * one-to-one assignment solved exactly. */
  permutation(M: Mat3): Int32Array | null {
    const n = this.points.length;
    const options = new Array<number[]>(n);
    const perm = new Int32Array(n);
    const used = new Uint8Array(n);
    let clash = false;
    for (let i = 0; i < n; i++) {
      options[i] = this.matches(apply(M, this.points[i]), this.labels[i]);
      if (options[i].length === 0) return null;
      const j = options[i][0];
      if (used[j]) clash = true;
      used[j] = 1;
      perm[i] = j;
    }
    return clash ? perfectMatching(options) : perm;
  }

  isSymmetry(M: Mat3): boolean {
    return this.permutation(M) !== null;
  }
}

/**
 * A one-to-one assignment i → options[i][·] covering every i, or null
 * (Kuhn's augmenting paths; options lists are tiny, so this is cheap).
 */
function perfectMatching(options: number[][]): Int32Array | null {
  const n = options.length;
  const owner = new Int32Array(n).fill(-1); // atom → image assigned to it
  const augment = (i: number, seen: Uint8Array): boolean => {
    for (const j of options[i]) {
      if (seen[j]) continue;
      seen[j] = 1;
      if (owner[j] < 0 || augment(owner[j], seen)) {
        owner[j] = i;
        return true;
      }
    }
    return false;
  };
  for (let i = 0; i < n; i++) if (!augment(i, new Uint8Array(n))) return null;
  const perm = new Int32Array(n);
  owner.forEach((i, j) => (perm[i] = j));
  return perm;
}

/** A point-group operation, named from its matrix. */
export interface PointOperation {
  /** "E", "i", "σ", "C" (proper rotation C_n^k) or "S" (improper S_n^k). */
  kind: "E" | "i" | "σ" | "C" | "S";
  /** Symbol, e.g. "E", "C3", "C3^2", "σ", "S4^3", "i". */
  symbol: string;
  /** n of C_n / S_n. */
  order?: number;
  /** k of C_n^k / S_n^k (coprime with n). */
  power?: number;
  /** Rotation axis (C, S) or plane normal (σ), unit length. */
  axis?: Vec3;
  /** Row-major 3×3 matrix (Cartesian, about the centre). */
  matrix: Mat3;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Name an orthogonal matrix: identity, inversion, reflection, C_n^k or
 * S_n^k with n ≤ maxOrder (the group's highest C_n or S_n order). */
export function describeOperation(M: Mat3, maxOrder = 60): PointOperation {
  const det =
    M[0] * (M[4] * M[8] - M[5] * M[7]) -
    M[1] * (M[3] * M[8] - M[5] * M[6]) +
    M[2] * (M[3] * M[7] - M[4] * M[6]);
  const proper = det > 0;
  // An improper operation is −R for a proper R: name R, then translate.
  const R = proper ? M : M.map((x) => -x);
  const trace = R[0] + R[4] + R[8];
  const angle = Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))); // of R, in [0, π]

  if (angle < 1e-3)
    return proper
      ? { kind: "E", symbol: "E", matrix: M }
      : { kind: "i", symbol: "i", matrix: M };

  // Axis of R, oriented so that R turns by +angle about it: from the
  // antisymmetric part (R − Rᵀ = 2·sin θ·[axis]×), or for a half turn from R + I.
  let axis = unit([R[7] - R[5], R[2] - R[6], R[3] - R[1]]);
  if (!axis || angle > Math.PI - 1e-3) {
    const cols: Vec3[] = [0, 1, 2].map((c) => [
      R[c] + IDENTITY[c],
      R[3 + c] + IDENTITY[3 + c],
      R[6 + c] + IDENTITY[6 + c],
    ]);
    axis = unit(cols.reduce((best, c) => (norm(c) > norm(best) ? c : best)))!;
  }

  if (!proper && angle > Math.PI - 1e-3) {
    // −(half turn) is the reflection through the plane ⟂ axis.
    return { kind: "σ", symbol: "σ", axis: canonicalAxis(axis), matrix: M };
  }

  // One orientation per axis (so C3 and C3² share it): flipping the axis
  // turns +θ into 2π − θ.
  const oriented = canonicalAxis(axis);
  const signed = oriented === axis ? angle : 2 * Math.PI - angle;
  axis = oriented;
  // M = −R(θ) = S(θ + π) about the same axis: rotation by θ + π, then σh.
  const turn = proper ? signed : (signed + Math.PI) % (2 * Math.PI);
  const { n, k } = fraction(turn / (2 * Math.PI), maxOrder);
  if (proper) {
    return {
      kind: "C",
      symbol: k === 1 ? `C${n}` : `C${n}^${k}`,
      order: n,
      power: k,
      axis,
      matrix: M,
    };
  }
  return {
    kind: "S",
    symbol: k === 1 ? `S${n}` : `S${n}^${k}`,
    order: n,
    power: k,
    axis,
    matrix: M,
  };
}

/** The axis or its negative, whichever has its first non-zero component positive. */
export function canonicalAxis(a: Vec3): Vec3 {
  for (const c of a) {
    if (Math.abs(c) > 1e-6) return c > 0 ? a : scale(a, -1);
  }
  return a;
}

/** The fraction k/n (n ≤ maxN, k coprime with n) closest to x ∈ (0, 1). */
function fraction(x: number, maxN: number): { n: number; k: number } {
  let best = { n: 1, k: 1, err: Infinity };
  for (let n = 1; n <= maxN; n++) {
    const k = Math.round(x * n);
    const err = Math.abs(x - k / n);
    if (k > 0 && k < n && gcd(k, n) === 1 && err < best.err - 1e-9)
      best = { n, k, err };
  }
  return { n: best.n, k: best.k };
}
