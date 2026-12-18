/**
 * Point-group detection for a finite set of labelled points: a molecule, a
 * cluster, or any region of a crystal (pass its atoms' Cartesian positions,
 * unwrapped). The standard flowchart (as pymatgen's PointGroupAnalyzer):
 *
 * 1. Centre on the centroid (any symmetry fixes it; labels need no masses)
 *    and diagonalise the inertia tensor (unit masses).
 * 2. Its eigenvalues sort the shape: linear (one ≈ 0), spherical top (all
 *    equal: T, O, I families), symmetric top (two equal: the unique axis
 *    is the main axis), asymmetric top (none equal: every symmetry axis or
 *    mirror normal is a principal axis).
 * 3. Candidate axes and mirror normals come from one anchor atom p in the
 *    smallest set of look-alike atoms (same label, same distance from the
 *    centre): every symmetry either fixes p or sends it to another atom q
 *    of that set. A C2 axis is then along p or p + q, a mirror normal along
 *    p − q, and a C_n axis (n ≥ 3) normal to the isosceles triangle
 *    p, Rp, R²p. That is O(m) candidates (O(m²) for C_n), each tested in
 *    O(n) by a spatial hash.
 * 4. The full group is the closure of the generators found.
 *
 * Cost: well under a millisecond for small molecules, ~5 ms for C60.
 */
import {
  cross,
  describeOperation,
  dot,
  IDENTITY,
  improper,
  INVERSION,
  multiply,
  norm,
  reflection,
  rotation,
  scale,
  sub,
  SymmetryTester,
  symmetricEigen,
  unit,
  type Mat3,
  type PointOperation,
  type Vec3,
} from "./geometry";

export type { PointOperation } from "./geometry";

export interface PointGroupOptions {
  /** Distance (Å) within which an operation must map each atom onto one
   * with the same label. Default 0.3 (as pymatgen). */
  tolerance?: number;
  /** Relative tolerance for equal moments of inertia. Default 0.01. */
  eigenTolerance?: number;
  /** Centre of the operations. Default: the centroid of the points. */
  centre?: ArrayLike<number>;
}

export interface SymmetryElements {
  /** Proper rotation axes with their highest order (Infinity: linear). */
  axes: { axis: Vec3; order: number }[];
  /** Mirror plane normals. */
  planes: Vec3[];
  /** Improper rotation axes S_n (n > 2) with their highest order. */
  improperAxes: { axis: Vec3; order: number }[];
  inversion: boolean;
}

export interface PointGroupResult {
  /** Schoenflies symbol: "C1", "Cs", "Ci", "Cn", "Cnv", "Cnh", "Dn", "Dnh",
   * "Dnd", "S2n", "T", "Td", "Th", "O", "Oh", "I", "Ih", "C∞v", "D∞h", or
   * "Kh" (a single point). */
  schoenflies: string;
  /** Centre of the operations (Cartesian). */
  centre: Vec3;
  /** Every operation of the group, about the centre. Linear and atomic
   * groups are infinite: for them, E, plus i, σh and C2 where present. */
  operations: PointOperation[];
  elements: SymmetryElements;
  /** For each atom, the lowest index of an atom equivalent to it. */
  equivalentAtoms: Int32Array;
}

/** Highest proper rotation order in the group (2 for the low groups). */
function mainOrder(symbol: string): number {
  if (/^I/.test(symbol)) return 5;
  if (/^O/.test(symbol)) return 4;
  if (/^T/.test(symbol)) return 3;
  const m = /^[CDS](\d+)/.exec(symbol);
  return m ? Math.max(2, Number(m[1])) : 2;
}

/** Group orders by Schoenflies family, for n-fold main axes. */
function expectedOrder(symbol: string): number {
  const fixed: Record<string, number> = {
    C1: 1,
    Cs: 2,
    Ci: 2,
    T: 12,
    Td: 24,
    Th: 24,
    O: 24,
    Oh: 48,
    I: 60,
    Ih: 120,
  };
  if (symbol in fixed) return fixed[symbol];
  const m = /^([CDS])(\d+)([vhd]?)$/.exec(symbol);
  if (!m) return Infinity;
  const n = Number(m[2]);
  if (m[1] === "S") return n;
  if (m[1] === "C") return m[3] ? 2 * n : n;
  return m[3] ? 4 * n : 2 * n;
}

/**
 * Detect the point group of labelled points (Cartesian positions, Å).
 *
 * @param positions - One [x, y, z] per point.
 * @param labels - One label per point (e.g. element symbols); only equal
 *   labels may be swapped by an operation.
 */
export function pointGroup(
  positions: ArrayLike<ArrayLike<number>>,
  labels: readonly string[],
  options: PointGroupOptions = {},
): PointGroupResult {
  const n = positions.length;
  if (n === 0) throw new Error("pointGroup: no points");
  if (labels.length !== n)
    throw new Error(`pointGroup: ${labels.length} labels for ${n} points`);
  const tol = options.tolerance ?? 0.3;
  const eigTol = options.eigenTolerance ?? 0.01;
  if (!(tol > 0 && Number.isFinite(tol)))
    throw new Error(`pointGroup: tolerance must be positive, got ${tol}`);
  if (!(eigTol >= 0 && Number.isFinite(eigTol)))
    throw new Error(
      `pointGroup: eigenTolerance must be non-negative, got ${eigTol}`,
    );
  for (let i = 0; i < n; i++) {
    const p = positions[i];
    if (!(
      Number.isFinite(p[0]) &&
      Number.isFinite(p[1]) &&
      Number.isFinite(p[2])
    ))
      throw new Error(`pointGroup: point ${i} is not three finite numbers`);
  }
  const c = options.centre;
  if (
    c &&
    !(Number.isFinite(c[0]) && Number.isFinite(c[1]) && Number.isFinite(c[2]))
  )
    throw new Error("pointGroup: centre is not three finite numbers");

  const centre: Vec3 = options.centre
    ? [options.centre[0], options.centre[1], options.centre[2]]
    : ([0, 1, 2].map(
        (k) =>
          Array.from({ length: n }, (_, i) => positions[i][k]).reduce(
            (a, b) => a + b,
            0,
          ) / n,
      ) as Vec3);
  const points = Array.from({ length: n }, (_, i) => sub(positions[i], centre));
  const search = new Search(points, labels, tol);

  const { symbol, generators } = classify(search, eigTol);
  return finish(search, centre, symbol, generators);
}

type Classified = { symbol: string; generators: Mat3[] };

/** The Schoenflies symbol and generators of the group. */
function classify(s: Search, eigTol: number): Classified {
  if (s.points.every((p) => norm(p) < s.tol))
    return { symbol: "Kh", generators: [] };

  const { values, vectors } = symmetricEigen(s.inertia());
  const big = values[2];
  const equal = (a: number, b: number) => Math.abs(a - b) <= eigTol * big;

  if (values[0] <= eigTol * big) return linear(s, vectors[0]);
  if (s.maybeCubic(values[2] - values[0])) {
    const found = cubic(s);
    if (found) return found;
  }
  if (equal(values[0], values[2]))
    return symmetricTop(s, s.bestAxis(vectors), vectors);
  if (equal(values[0], values[1])) return symmetricTop(s, vectors[2], vectors);
  if (equal(values[1], values[2])) return symmetricTop(s, vectors[0], vectors);
  return asymmetricTop(s, vectors, values);
}

function linear(s: Search, axis: Vec3): Classified {
  return s.has(INVERSION)
    ? { symbol: "D∞h", generators: [INVERSION, reflection(axis)] }
    : { symbol: "C∞v", generators: [] };
}

/**
 * Every C2 axis and mirror normal of an asymmetric top is a principal axis.
 * Noise can hide a degeneracy, so a principal axis of higher order sends
 * the molecule to the symmetric-top branch instead. And when two moments
 * are nearly equal, noise turns their axes freely within their plane: a C2
 * there is found from the atoms instead, as a C2 ⟂ the third axis.
 */
function asymmetricTop(
  s: Search,
  principal: Vec3[],
  moments: number[],
): Classified {
  const found = principal.map((a) => s.rotationOrder(a));
  const top = found.reduce((best, f) => (f.order > best.order ? f : best));
  if (top.order >= 2) return symmetricTop(s, top.axis, principal, top.order);
  for (const [k, l, other] of [
    [0, 1, 2],
    [1, 2, 0],
  ]) {
    if (moments[l] - moments[k] > s.momentNoise()) continue;
    const c2 = s.perpendicularC2(principal[other]);
    if (c2) return symmetricTop(s, c2, principal, 2);
  }
  return noRotation(s, principal);
}

/**
 * Given the main axis (order n): perpendicular C2s make it a D group, then
 * mirrors and improper axes tell the groups apart. With no rotation about
 * the main axis the degeneracy was accidental: try the anchor candidates.
 */
function symmetricTop(
  s: Search,
  main: Vec3,
  principal: Vec3[],
  order?: number,
): Classified {
  // `order` comes with an axis already fitted by rotationOrder.
  const { axis: refined, order: n } = order
    ? { axis: main, order }
    : s.rotationOrder(main);
  if (n < 2) {
    // An accidental degeneracy: any C2 lies in the degenerate plane, ⟂ main.
    const c2 = s.perpendicularC2(refined);
    if (c2) {
      const found = s.rotationOrder(c2);
      return symmetricTop(s, found.axis, principal, Math.max(2, found.order));
    }
    const best = s.rotationOrder(s.bestAxis(principal));
    return best.order >= 2
      ? symmetricTop(s, best.axis, principal, best.order)
      : noRotation(s, principal);
  }
  main = refined;
  const Cn = rotation(main, n);
  const sigmaH = s.element("σ", main);

  const c2 = s.perpendicularC2(main);
  if (c2) {
    const gens = [Cn, rotation(c2, 2)];
    if (sigmaH)
      return { symbol: `D${n}h`, generators: [...gens, reflection(sigmaH)] };
    const sigmaD = s.verticalMirror(main);
    if (sigmaD)
      return { symbol: `D${n}d`, generators: [...gens, reflection(sigmaD)] };
    return { symbol: `D${n}`, generators: gens };
  }
  if (sigmaH) return { symbol: `C${n}h`, generators: [Cn, reflection(sigmaH)] };
  const sigmaV = s.verticalMirror(main);
  if (sigmaV) return { symbol: `C${n}v`, generators: [Cn, reflection(sigmaV)] };
  const S2n = s.element("S", main, 2 * n);
  if (S2n) return { symbol: `S${2 * n}`, generators: [improper(S2n, 2 * n)] };
  return { symbol: `C${n}`, generators: [Cn] };
}

/** No proper rotation: Cs, Ci or C1. */
function noRotation(s: Search, principal: Vec3[]): Classified {
  const mirror = s.first([...principal, ...s.mirrorNormals()], (a) =>
    s.element("σ", a),
  );
  if (mirror) return { symbol: "Cs", generators: [reflection(mirror)] };
  if (s.has(INVERSION)) return { symbol: "Ci", generators: [INVERSION] };
  return { symbol: "C1", generators: [] };
}

/** T, O or I families: two non-parallel axes of order 5, 4 or 3. Null if
 * there are none (an accidentally spherical top). */
function cubic(s: Search): Classified | null {
  const axes = s.highOrderAxes();
  for (const [order, family] of [
    [5, "I"],
    [4, "O"],
    [3, "T"],
  ] as const) {
    // Axes of T, O and I are at least 63° apart; anything closer to the first
    // axis is the same axis seen through noise.
    const found: Vec3[] = [];
    for (const a of axes) {
      if (
        found.length &&
        Math.abs(dot(found[0], a)) > Math.cos((30 * Math.PI) / 180)
      )
        continue;
      const axis = s.element("C", a, order);
      if (axis) found.push(axis);
      if (found.length === 2) break;
    }
    if (found.length < 2) continue;
    const gens = [rotation(found[0], order), rotation(found[1], order)];
    if (s.has(INVERSION))
      return { symbol: `${family}h`, generators: [...gens, INVERSION] };
    if (family === "T") {
      const mirror = s.first(s.mirrorNormals(), (a) => s.element("σ", a));
      if (mirror)
        return { symbol: "Td", generators: [...gens, reflection(mirror)] };
    }
    return { symbol: family, generators: gens };
  }
  return null;
}

/** Close the group, name its operations, and collect elements and orbits. */
function finish(
  s: Search,
  centre: Vec3,
  symbol: string,
  generators: Mat3[],
): PointGroupResult {
  // Distinct operations of the group differ by at least a 2π/n turn, so
  // compare (and name) them on that scale.
  const n = mainOrder(symbol);
  const matrices = closure(
    generators,
    expectedOrder(symbol),
    Math.min(0.05, Math.PI / n),
  );
  const operations = matrices.map((M) => describeOperation(M, 2 * n));

  // Orbits under the group are orbits under its generators.
  const parent = Int32Array.from({ length: s.points.length }, (_, i) => i);
  const root = (i: number): number =>
    parent[i] === i ? i : (parent[i] = root(parent[i]));
  for (const M of generators) {
    const perm = s.tester.permutation(M);
    if (!perm) continue;
    perm.forEach((j, i) => {
      const [a, b] = [root(i), root(j)];
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    });
  }
  const equivalentAtoms = Int32Array.from(parent, (_, i) => root(i));

  const linear = symbol === "C∞v" || symbol === "D∞h";
  const elements = elementsOf(
    operations,
    Math.cos(Math.min(0.045, Math.PI / (2 * n))),
  );
  if (linear) {
    const { vectors } = symmetricEigen(s.inertia());
    elements.axes.unshift({ axis: vectors[0], order: Infinity });
  }
  return { schoenflies: symbol, centre, operations, elements, equivalentAtoms };
}

/** All products of the generators, up to `maxOrder` elements; matrices
 * equal entry by entry within `tol` count once. */
function closure(generators: Mat3[], maxOrder: number, tol: number): Mat3[] {
  const group: Mat3[] = [IDENTITY];
  const same = (A: Mat3, B: Mat3) =>
    A.every((a, k) => Math.abs(a - B[k]) < tol);
  for (let i = 0; i < group.length && group.length < maxOrder; i++) {
    for (const g of generators) {
      const product = multiply(g, group[i]);
      if (!group.some((h) => same(h, product))) group.push(product);
      if (group.length >= maxOrder) break;
    }
  }
  return group;
}

/** Symmetry elements of the operations; axes with |cos| > sameAxis are one. */
function elementsOf(
  operations: PointOperation[],
  sameAxis: number,
): SymmetryElements {
  const axes: { axis: Vec3; order: number }[] = [];
  const improperAxes: { axis: Vec3; order: number }[] = [];
  const planes: Vec3[] = [];
  const add = (
    list: { axis: Vec3; order: number }[],
    axis: Vec3,
    order: number,
  ) => {
    const known = list.find((e) => Math.abs(dot(e.axis, axis)) > sameAxis);
    if (!known) list.push({ axis, order });
    else known.order = Math.max(known.order, order);
  };
  for (const op of operations) {
    if (op.kind === "C") add(axes, op.axis!, op.order!);
    if (op.kind === "S" && op.order! > 2)
      add(improperAxes, op.axis!, op.order!);
    if (
      op.kind === "σ" &&
      !planes.some((p) => Math.abs(dot(p, op.axis!)) > sameAxis)
    )
      planes.push(op.axis!);
  }
  axes.sort((a, b) => b.order - a.order);
  improperAxes.sort((a, b) => b.order - a.order);
  return {
    axes,
    planes,
    improperAxes,
    inversion: operations.some((op) => op.kind === "i"),
  };
}

/** Unit directions, one per line (u and −u count once). */
function dedupe(directions: (Vec3 | null)[]): Vec3[] {
  const out: Vec3[] = [];
  for (const d of directions) {
    const u = d && unit(d);
    if (u && !out.some((e) => Math.abs(dot(e, u)) > 0.9999)) out.push(u);
  }
  return out;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** The centred points, their symmetry test, and candidate symmetry elements. */
class Search {
  readonly tester: SymmetryTester;
  /** The same test at twice the tolerance, to find the atom pairing for
   * refitting an axis that is slightly off (see `element`). */
  private readonly loose: SymmetryTester;
  /** Look-alike atoms (same label, same distance from the centre, not on
   * it), smallest first. Every symmetry maps each set onto itself. */
  readonly sets: number[][];

  constructor(
    readonly points: Vec3[],
    readonly labels: readonly string[],
    readonly tol: number,
  ) {
    this.tester = new SymmetryTester(points, labels, tol);
    this.loose = new SymmetryTester(points, labels, 2 * tol);
    this.sets = this.lookAlikes();
  }

  has(M: Mat3): boolean {
    return this.tester.isSymmetry(M);
  }

  /** The first non-null result of f over the candidates. */
  first<T>(candidates: Vec3[], f: (a: Vec3) => T | null): T | null {
    for (const a of candidates) {
      const r = f(a);
      if (r !== null) return r;
    }
    return null;
  }

  /**
   * The axis of a symmetry: C_n or S_n about `axis`, or the mirror with
   * normal `axis` — or null. Candidate axes come from noisy inertia axes or
   * atom positions, and a small tilt moves far atoms a lot, so an operation
   * that fits only within 2·tol is refitted to the atom pairing it implies:
   * for a rotation every y − x is ⟂ the axis, for a mirror along the normal,
   * for an improper rotation every x + y is ⟂ the axis. The refitted
   * operation must then pass at tol.
   */
  element(kind: "C" | "S" | "σ", axis: Vec3, n = 2): Vec3 | null {
    const matrix = (a: Vec3) =>
      kind === "C"
        ? rotation(a, n)
        : kind === "S"
          ? improper(a, n)
          : reflection(a);
    if (this.has(matrix(axis))) return axis;
    const perm = this.loose.permutation(matrix(axis));
    if (!perm) return null;

    const A = new Array<number>(9).fill(0);
    perm.forEach((j, i) => {
      const [x, y] = [this.points[i], this.points[j]];
      const v =
        kind === "S" ? [x[0] + y[0], x[1] + y[1], x[2] + y[2]] : sub(y, x);
      for (let a = 0; a < 3; a++)
        for (let b = 0; b < 3; b++) A[3 * a + b] += v[a] * v[b];
    });
    const { values, vectors } = symmetricEigen(A);
    let fitted: Vec3 | null;
    if (kind === "σ") {
      fitted = values[2] > 0 ? vectors[2] : null;
    } else if (values[1] > 0.01 * values[2]) {
      fitted = vectors[0]; // the vectors span a plane: the axis is its normal
    } else {
      // They lie along one line: keep the axis, made ⟂ to it.
      fitted = unit(sub(axis, scale(vectors[2], dot(axis, vectors[2]))));
    }
    if (!fitted) return null;
    if (dot(fitted, axis) < 0) fitted = scale(fitted, -1); // keep the sense of rotation
    return this.has(matrix(fitted)) ? fitted : null;
  }

  /** Inertia tensor with unit masses: Σ (|r|²·I − r·rᵀ). */
  inertia(): Mat3 {
    const I = new Array<number>(9).fill(0);
    for (const r of this.points) {
      const r2 = dot(r, r);
      for (let a = 0; a < 3; a++)
        for (let b = 0; b < 3; b++)
          I[3 * a + b] += (a === b ? r2 : 0) - r[a] * r[b];
    }
    return I;
  }

  private lookAlikes(): number[][] {
    const byLabel = new Map<string, number[]>();
    this.points.forEach((p, i) => {
      if (norm(p) < this.tol) return; // on the centre: fixed by everything
      const list = byLabel.get(this.labels[i]) ?? [];
      list.push(i);
      byLabel.set(this.labels[i], list);
    });
    const sets: number[][] = [];
    for (const list of byLabel.values()) {
      const r = (i: number) => norm(this.points[i]);
      const sorted = list.sort((i, j) => r(i) - r(j));
      let current = [sorted[0]];
      for (let k = 1; k < sorted.length; k++) {
        if (r(sorted[k]) - r(sorted[k - 1]) > this.tol) {
          sets.push(current);
          current = [];
        }
        current.push(sorted[k]);
      }
      sets.push(current);
    }
    return sets.sort((a, b) => a.length - b.length);
  }

  /** Points of the smallest look-alike set with at least `min` atoms off
   * `axis` (or `min` atoms at all), restricted to those off the axis. */
  private anchorSet(axis?: Vec3, min = 2): Vec3[] {
    const off = (i: number) =>
      !axis || norm(cross(axis, this.points[i])) > this.tol;
    for (const set of this.sets) {
      const kept = set.filter(off);
      if (kept.length >= min) return kept.map((i) => this.points[i]);
    }
    return [];
  }

  /**
   * Could this be T, O or I? Their orbits have at least 4 atoms, and their
   * moments of inertia are equal, up to what noise explains: moving each
   * atom by at most tol shifts the moments by at most 4·tol·Σ|r|.
   */
  maybeCubic(momentSpread: number): boolean {
    if (this.sets.length === 0 || this.sets[0].length < 4) return false;
    return momentSpread <= this.momentNoise();
  }

  /** The most moving each atom by up to tol can shift a moment of inertia. */
  momentNoise(): number {
    return 4 * this.tol * this.points.reduce((sum, p) => sum + norm(p), 0);
  }

  /** Highest n with C_n about `axis` (1 if none), with the axis as fitted by
   * `element`. An n-fold axis splits each look-alike set's off-axis atoms
   * into orbits of n, so n divides them all. */
  rotationOrder(axis: Vec3): { axis: Vec3; order: number } {
    let g = 0;
    for (const set of this.sets) {
      const offAxis = set.filter(
        (i) => norm(cross(axis, this.points[i])) > this.tol,
      ).length;
      if (offAxis) g = gcd(g, offAxis);
    }
    for (let order = g; order >= 2; order--) {
      if (g % order !== 0) continue;
      const fitted = this.element("C", axis, order);
      if (fitted) return { axis: fitted, order };
    }
    return { axis, order: 1 };
  }

  /** The axis of highest rotation order among the principal axes and the C2
   * candidates (used when the inertia tensor does not single one out). */
  bestAxis(principal: Vec3[]): Vec3 {
    const set = this.anchorSet();
    const twofold = set.length
      ? [
          set[0],
          ...set.map(
            (q) =>
              [set[0][0] + q[0], set[0][1] + q[1], set[0][2] + q[2]] as Vec3,
          ),
        ]
      : [];
    let best = { axis: principal[2], order: 1 };
    for (const axis of dedupe([
      ...principal,
      ...this.highOrderAxes(),
      ...twofold,
    ])) {
      const found = this.rotationOrder(axis);
      if (found.order > best.order) best = found;
    }
    return best.axis;
  }

  /**
   * Candidate C_n axes, n ≥ 3. With anchor p: the axis is along p, or p is
   * moved to q = Rp and r = R²p, and the axis is the normal of the triangle
   * p, q, r, which has |q − p| = |r − q|.
   */
  highOrderAxes(): Vec3[] {
    const set = this.anchorSet(undefined, 3);
    if (set.length < 3) return [];
    const p = set[0];
    const axes: (Vec3 | null)[] = [p];
    for (const q of set) {
      const side = norm(sub(q, p));
      if (side < this.tol) continue;
      for (const r of set) {
        if (
          r === q ||
          r === p ||
          Math.abs(norm(sub(r, q)) - side) > 2 * this.tol
        )
          continue;
        axes.push(cross(sub(q, p), sub(r, p)));
      }
    }
    return dedupe(axes);
  }

  /**
   * Candidate mirror normals. With anchors p, p′ (not collinear with the
   * centre): a mirror moves p to q (normal p − q), or fixes p and moves p′
   * to q (normal p′ − q), or fixes both (normal p × p′).
   */
  mirrorNormals(): Vec3[] {
    const set = this.anchorSet();
    if (!set.length) return [];
    const p = set[0];
    const p2 = set.find((q) => norm(cross(unit(p)!, q)) > this.tol);
    const normals: (Vec3 | null)[] = set.map((q) => sub(p, q));
    if (p2) normals.push(...set.map((q) => sub(p2, q)), cross(p, p2));
    return dedupe(normals);
  }

  /**
   * A C2 axis ⟂ main, if any. With anchor p off the main axis, the C2 fixes
   * p (axis along p), sends it to q (along p + q), or to the point opposite
   * (along main × p); each projected onto the plane ⟂ main.
   */
  perpendicularC2(main: Vec3): Vec3 | null {
    const set = this.anchorSet(main);
    if (!set.length) return null;
    const p = set[0];
    const flat = (v: Vec3): Vec3 => sub(v, scale(main, dot(v, main)));
    const candidates = dedupe([
      cross(main, p),
      ...set.map((q) => flat([p[0] + q[0], p[1] + q[1], p[2] + q[2]])),
    ]);
    return this.first(candidates, (a) =>
      Math.abs(dot(a, main)) < 1e-3 ? this.element("C", a, 2) : null,
    );
  }

  /**
   * The normal of a mirror containing the main axis, if any. With anchor p
   * off the main axis, it fixes p (normal main × p) or sends it to q
   * (normal p − q).
   */
  verticalMirror(main: Vec3): Vec3 | null {
    const set = this.anchorSet(main);
    if (!set.length) return null;
    const p = set[0];
    const flat = (v: Vec3): Vec3 => sub(v, scale(main, dot(v, main)));
    for (const normal of dedupe([
      cross(main, p),
      ...set.map((q) => flat(sub(p, q))),
    ])) {
      if (Math.abs(dot(normal, main)) > 1e-3) continue;
      const fitted = this.element("σ", normal);
      if (fitted) return fitted;
    }
    return null;
  }
}
