import { createMatrix, type Matrix } from "../../matrix/matrix";
import { eigh } from "../../matrix/operations/eigen/eigh";
import type { Structure } from "../structure";
import { supercell } from "./supercell";

/**
 * One way to put two cells in the same setting: integer matrices P and Q
 * with (P A) row i deformed into (Q B) row i, A and B the reference and
 * deformed lattice vectors (rows). One of P, Q is the identity: the other
 * cell is a supercell (|det| > 1) or another setting (|det| = 1) of it.
 */
export interface LatticeMatch {
  /** Applied to the reference lattice (rows: integer combinations of a, b, c). */
  referenceMatrix: Matrix;
  /** Applied to the deformed lattice. */
  deformedMatrix: Matrix;
  /** Deformation gradient from P A to Q B (Cartesian): (Q B)ᵀ = F (P A)ᵀ. */
  F: Matrix;
  /** Principal stretches of F, ascending. */
  stretches: [number, number, number];
  /** Size of the strain, ‖ln U‖ = √(Σ ln² λ): the ranking key, the same either way round. */
  hencky: number;
}

export interface LatticeCorrespondenceOptions {
  /**
   * Largest accepted strain: every principal stretch within
   * [1 − maxStretch, 1 + maxStretch]. In (0, 0.25). Default 0.1.
   */
  maxStretch?: number;
  /** Refuse (throw) rather than enumerate more lattice vectors than this per cell vector. Default 200,000. */
  maxCandidates?: number;
}

export interface LatticeCorrespondence {
  /** The match with the smallest strain (ties: smaller index, then lexicographic matrices). */
  best: LatticeMatch;
  /**
   * Every match with the same principal stretches as `best`, `best` first:
   * symmetry-equivalent choices (orientational variants). One for a
   * triclinic pair; 24 between two cubic cells.
   */
  variants: LatticeMatch[];
  /** Every match within `maxStretch`, smallest strain first. */
  all: LatticeMatch[];
  /** The reference in `best`'s setting (a supercell when `best.referenceMatrix` is not the identity). */
  reference: Structure;
  /** The deformed structure in `best`'s setting. Pass both to {@link strainBetween}. */
  deformed: Structure;
}

/** Relative slack on the necessary length windows, so rounding never prunes a
 * true match; the exact stretch test decides. */
const SLACK = 1e-9;
/** Stretches equal within this are the same strain (variants, ties). */
const SAME = 1e-6;

type M3 = number[];

const det3 = (m: M3) =>
  m[0] * (m[4] * m[8] - m[5] * m[7]) -
  m[1] * (m[3] * m[8] - m[5] * m[6]) +
  m[2] * (m[3] * m[7] - m[4] * m[6]);

function inv3(m: M3): M3 {
  const d = det3(m);
  return [
    (m[4] * m[8] - m[5] * m[7]) / d,
    (m[2] * m[7] - m[1] * m[8]) / d,
    (m[1] * m[5] - m[2] * m[4]) / d,
    (m[5] * m[6] - m[3] * m[8]) / d,
    (m[0] * m[8] - m[2] * m[6]) / d,
    (m[2] * m[3] - m[0] * m[5]) / d,
    (m[3] * m[7] - m[4] * m[6]) / d,
    (m[1] * m[6] - m[0] * m[7]) / d,
    (m[0] * m[4] - m[1] * m[3]) / d,
  ];
}

const mul3 = (a: M3, b: M3): M3 =>
  Array.from({ length: 9 }, (_, k) => {
    const i = (k / 3) | 0;
    const j = k % 3;
    return a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
  });

const T3 = (m: M3): M3 => [
  m[0],
  m[3],
  m[6],
  m[1],
  m[4],
  m[7],
  m[2],
  m[5],
  m[8],
];

const IDENTITY: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** F with (target rows)ᵀ = F (source rows)ᵀ: F = Tᵀ S⁻ᵀ. */
const gradient = (source: M3, target: M3) => mul3(T3(target), T3(inv3(source)));

/** Principal stretches of F (ascending): √eig(FᵀF). */
function principalStretches(F: M3): [number, number, number] {
  const C = mul3(T3(F), F);
  const sym = C.map((x, k) => (x + C[3 * (k % 3) + ((k / 3) | 0)]) / 2);
  const { values } = eigh(createMatrix(3, 3, sym));
  return [Math.sqrt(values[0]), Math.sqrt(values[1]), Math.sqrt(values[2])];
}

const norm = (x: number, y: number, z: number) =>
  Math.sqrt(x * x + y * y + z * z);

/**
 * Every integer M with B = F (M A) row by row and all stretches of F in
 * [lo, hi]. Exhaustive: if b = F v then |v| ∈ [|b|/hi, |b|/lo], so each row of
 * M A is a lattice vector of A in that shell, and every such vector is listed
 * (|n_j| ≤ |v| |a*_j|, a* the dual basis). Pairs are pruned by the same
 * necessary window on |v_i ± v_j|; each surviving triple is tested exactly.
 */
function search(
  A: M3,
  B: M3,
  lo: number,
  hi: number,
  maxCandidates: number,
): { M: M3; stretches: [number, number, number] }[] {
  const dual = T3(inv3(A)); // rows a*_j: a_i · a*_j = δ_ij
  const dualNorm = [0, 1, 2].map((j) =>
    norm(dual[3 * j], dual[3 * j + 1], dual[3 * j + 2]),
  );
  const rowB = (i: number) => [B[3 * i], B[3 * i + 1], B[3 * i + 2]];
  const window = (length: number) => [
    (length / hi) * (1 - SLACK),
    (length / lo) * (1 + SLACK),
  ];

  // Candidates per deformed vector: integer coefficients n and the Cartesian v = n A.
  const candidates = [0, 1, 2].map((i) => {
    const b = rowB(i);
    const [min, max] = window(norm(b[0], b[1], b[2]));
    const bound = dualNorm.map((d) => Math.floor(max * d + SLACK));
    const box = bound.reduce((p, n) => p * (2 * n + 1), 1);
    if (box > maxCandidates * 50) {
      throw new Error(
        `latticeCorrespondence: deformed vector ${i + 1} (${norm(b[0], b[1], b[2]).toFixed(3)} Å) needs a search over ${box.toLocaleString("en-US")} lattice points; reduce the cells first or raise maxCandidates`,
      );
    }
    const out: { n: number[]; v: number[] }[] = [];
    for (let x = -bound[0]; x <= bound[0]; x++)
      for (let y = -bound[1]; y <= bound[1]; y++)
        for (let z = -bound[2]; z <= bound[2]; z++) {
          const v = [0, 1, 2].map(
            (c) => x * A[c] + y * A[3 + c] + z * A[6 + c],
          );
          const l = norm(v[0], v[1], v[2]);
          if (l >= min && l <= max) out.push({ n: [x, y, z], v });
        }
    if (out.length > maxCandidates) {
      throw new Error(
        `latticeCorrespondence: ${out.length.toLocaleString("en-US")} candidate lattice vectors for deformed vector ${i + 1} exceeds maxCandidates = ${maxCandidates.toLocaleString("en-US")}`,
      );
    }
    return out;
  });

  // Necessary windows for |v_i + v_j| and |v_i − v_j|.
  const pairWindow = (i: number, j: number, sign: number) => {
    const a = rowB(i);
    const b = rowB(j);
    return window(
      norm(a[0] + sign * b[0], a[1] + sign * b[1], a[2] + sign * b[2]),
    );
  };
  const windows = [
    [0, 1],
    [0, 2],
    [1, 2],
  ].map(([i, j]) => [pairWindow(i, j, 1), pairWindow(i, j, -1)]);
  const pairOk = (p: number[], q: number[], w: number[][]) => {
    const plus = norm(p[0] + q[0], p[1] + q[1], p[2] + q[2]);
    const minus = norm(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    return (
      plus >= w[0][0] && plus <= w[0][1] && minus >= w[1][0] && minus <= w[1][1]
    );
  };

  const found: { M: M3; stretches: [number, number, number] }[] = [];
  for (const c0 of candidates[0])
    for (const c1 of candidates[1]) {
      if (!pairOk(c0.v, c1.v, windows[0])) continue;
      for (const c2 of candidates[2]) {
        if (!pairOk(c0.v, c2.v, windows[1]) || !pairOk(c1.v, c2.v, windows[2]))
          continue;
        const V = [...c0.v, ...c1.v, ...c2.v];
        if (Math.abs(det3(V)) < 1e-9 * Math.abs(det3(A))) continue;
        const F = gradient(V, B);
        if (!(det3(F) > 0)) continue;
        const stretches = principalStretches(F);
        if (stretches[0] < lo * (1 - SLACK) || stretches[2] > hi * (1 + SLACK))
          continue;
        found.push({ M: [...c0.n, ...c1.n, ...c2.n], stretches });
      }
    }
  return found;
}

/**
 * Put two cells of the same crystal in the same setting, so their strain can
 * be measured: finds every lattice correspondence whose principal stretches
 * are all within ±`maxStretch`, ranks them by strain, and returns both
 * structures in the best one's setting (pass them to {@link strainBetween}).
 *
 * Handles swapped, negated or otherwise re-chosen lattice vectors, a rotated
 * structure, another setting (e.g. hexagonal vs rhombohedral), and one cell a
 * supercell of the other (e.g. a low-symmetry phase in a √2×√2×2 cell of its
 * parent). Not: two cells that are each a supercell of something else.
 *
 * Certain: the search is exhaustive (every lattice vector that could match is
 * enumerated), so no match within `maxStretch` is missed and none outside it
 * is returned. Symmetry-equivalent answers are all reported (`variants`).
 * @throws If no correspondence is within `maxStretch`, or the search would
 *   exceed `maxCandidates` (long, unreduced cell vectors).
 */
export function latticeCorrespondence(
  reference: Structure,
  deformed: Structure,
  options: LatticeCorrespondenceOptions = {},
): LatticeCorrespondence {
  const delta = options.maxStretch ?? 0.1;
  const maxCandidates = options.maxCandidates ?? 200_000;
  if (!(delta > 0 && delta < 0.25)) {
    throw new Error("latticeCorrespondence: maxStretch must be in (0, 0.25)");
  }
  const A = Array.from(reference.lattice.basis.data);
  const B = Array.from(deformed.lattice.basis.data);
  // The larger cell's vectors are lattice vectors of the smaller one. With
  // stretches within ±25%, an index ≥ 2 needs a volume ratio > 1 that way
  // round, so the direction is decided by volume; equal-size cells (index 1)
  // are found either way.
  const forward = Math.abs(det3(B)) >= Math.abs(det3(A));
  const matches: LatticeMatch[] = (
    forward
      ? search(A, B, 1 - delta, 1 + delta, maxCandidates)
      : search(B, A, 1 / (1 + delta), 1 / (1 - delta), maxCandidates)
  ).map(({ M }) => {
    const P = forward ? M : IDENTITY;
    const Q = forward ? IDENTITY : M;
    const F = gradient(mul3(P, A), mul3(Q, B));
    const stretches = principalStretches(F);
    return {
      referenceMatrix: createMatrix(3, 3, P),
      deformedMatrix: createMatrix(3, 3, Q),
      F: createMatrix(3, 3, F),
      stretches,
      hencky: Math.sqrt(stretches.reduce((s, l) => s + Math.log(l) ** 2, 0)),
    };
  });
  if (matches.length === 0) {
    throw new Error(
      `latticeCorrespondence: no lattice correspondence with every principal stretch within ±${delta} (is one cell a supercell of the other, and are they the same crystal?)`,
    );
  }

  const index = (m: LatticeMatch) =>
    Math.abs(det3(Array.from(m.referenceMatrix.data))) *
    Math.abs(det3(Array.from(m.deformedMatrix.data)));
  const entries = (m: LatticeMatch) => [
    ...m.referenceMatrix.data,
    ...m.deformedMatrix.data,
  ];
  const lexicographic = (a: LatticeMatch, b: LatticeMatch) => {
    const x = entries(a);
    const y = entries(b);
    for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return y[k] - x[k];
    return 0;
  };
  // Prefer the identity-like matrix among equals: larger diagonal entries first.
  matches.sort(
    (a, b) =>
      (Math.abs(a.hencky - b.hencky) > SAME ? a.hencky - b.hencky : 0) ||
      index(a) - index(b) ||
      lexicographic(a, b),
  );
  const best = matches[0];
  const variants = matches.filter((m) =>
    m.stretches.every((l, k) => Math.abs(l - best.stretches[k]) <= SAME),
  );
  const isIdentity = (m: Matrix) => m.data.every((x, k) => x === IDENTITY[k]);
  return {
    best,
    variants,
    all: matches,
    reference: isIdentity(best.referenceMatrix)
      ? reference
      : supercell(reference, best.referenceMatrix),
    deformed: isIdentity(best.deformedMatrix)
      ? deformed
      : supercell(deformed, best.deformedMatrix),
  };
}
