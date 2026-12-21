import type { Structure } from "../../structure";
import { composition } from "../../properties/formula";
import { EPSILON } from "../../../math/constants";
import { gcd, wrapFrac } from "../../../math/numeric";
import { canonicalize } from "../canonicalize";
import { getSymmetry } from "./spglib";
import { assignSites } from "./assign";
import { micDistanceSquared, reciprocalNormsFromMetric } from "../distance/utils";
import { createLattice, type Lattice } from "../../../lattice/lattice";
import { metricTensor } from "../../../lattice/metricTensor";
import { createMatrix } from "@/core/matrix/matrix";
import { determinant } from "@/core/matrix/operations/determinant";
import { inverse3x3 } from "@/core/matrix/operations/inverse/inverse3x3";
import { minkowski } from "@/core/matrix/operations/reduction/minkowski";
import type { Matrix } from "@/core/matrix/matrix";

export interface StructureMatchResult {
  matches: boolean;
  rms: number | null;
  maxDistance: number | null;
  distances: Float64Array | null;
}

function reducedComposition(
  comp: Record<string, number>,
): Record<string, number> {
  const counts = Object.values(comp);

  if (counts.length === 0) {
    return {};
  }

  const factor = counts.reduce((a, b) => gcd(a, b));
  const reduced: Record<string, number> = {};

  for (const [element, count] of Object.entries(comp)) {
    reduced[element] = count / factor;
  }

  return reduced;
}

function sameComposition(
  compA: Record<string, number>,
  compB: Record<string, number>,
): boolean {
  const elementsA = Object.keys(compA).sort();
  const elementsB = Object.keys(compB).sort();

  if (elementsA.length !== elementsB.length) {
    return false;
  }

  return elementsA.every(
    (element, index) =>
      element === elementsB[index] && compA[element] === compB[element],
  );
}

function noMatch(): StructureMatchResult {
  return {
    matches: false,
    rms: null,
    maxDistance: null,
    distances: null,
  };
}

/** Apply a constant fractional translation to a structure's sites. */
function translateStructure(structure: Structure, t: number[]): Structure {
  return {
    ...structure,
    sites: structure.sites.map((site) => ({
      ...site,
      frac: Float64Array.from([0, 1, 2], (d) => wrapFrac(site.frac[d] + t[d], EPSILON)),
    })),
  };
}

/**
 * Distinct global translations that could align `candidate` onto `a`.
 *
 * Anchors a site belonging to the least-common shared species in `a` and
 * aligns it to every same-species site in `candidate`. The true alignment is
 * always recovered by one of these translations, while choosing the rarest
 * shared species minimizes the number of candidates that must be tested.
 */
function candidateTranslations(a: Structure, candidate: Structure): number[][] {
  const candidateSpecies = new Set(
    candidate.sites.map((site) => site.species.symbol),
  );

  // Pick the shared species with the fewest sites in `a`.
  const counts = new Map<string, number>();

  for (const site of a.sites) {
    const symbol = site.species.symbol;

    if (candidateSpecies.has(symbol)) {
      counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
    }
  }

  let anchorSpecies = "";
  let anchorCount = Infinity;

  for (const [symbol, count] of counts) {
    if (count < anchorCount) {
      anchorSpecies = symbol;
      anchorCount = count;
    }
  }

  if (!anchorSpecies) return [];

  const anchorIndex = a.sites.findIndex(
    (site) => site.species.symbol === anchorSpecies,
  );

  if (anchorIndex < 0) return [];

  const fa = a.sites[anchorIndex].frac;
  const seen = new Set<string>();
  const out: number[][] = [];

  for (const site of candidate.sites) {
    if (site.species.symbol !== anchorSpecies) continue;

    const fb = site.frac;

    const t = [
      wrapFrac(fa[0] - fb[0], EPSILON),
      wrapFrac(fa[1] - fb[1], EPSILON),
      wrapFrac(fa[2] - fb[2], EPSILON),
    ];

    const key = `${t[0].toFixed(4)},${t[1].toFixed(4)},${t[2].toFixed(4)}`;

    if (!seen.has(key)) {
      seen.add(key);
      out.push(t);
    }
  }

  return out;
}

/** Relative difference in length, and difference in angle (degrees), allowed
 * between matched lattice vectors: pymatgen's StructureMatcher defaults. */
const LENGTH_TOL = 0.2;
const ANGLE_TOL = 5;

/** The structure on its Minkowski-reduced cell (same lattice, same positions). */
function onReducedCell(structure: Structure): Structure {
  const { basis, transform } = minkowski(structure.lattice.basis);
  return onBasis(structure, createLattice(basis), transform);
}

/** The structure's sites on the basis U·B of the same lattice (U unimodular):
 * r = f·B = (f·U⁻¹)·(U·B). `lattice` is what the result is given as its cell. */
function onBasis(structure: Structure, lattice: Lattice, U: Matrix): Structure {
  const V = inverse3x3(U).data;
  return {
    lattice,
    sites: structure.sites.map(({ species, frac: f }) => ({
      species,
      frac: Float64Array.from([0, 1, 2], (c) => f[0] * V[c] + f[1] * V[3 + c] + f[2] * V[6 + c]),
    })),
  };
}

/**
 * Every basis U·B of lattice `b` that looks like the basis of `a`: its three
 * vectors have the lengths and angles of a's within LENGTH_TOL and ANGLE_TOL,
 * after scaling b to a's volume. Best fit first. For equal lattices these are
 * the operations of the lattice point group (improper ones included, so mirror
 * images match); for different lattices (fcc and bcc) there are none.
 *
 * Both bases must be reduced: that keeps the coefficients of U small.
 */
function latticeMappings(a: Lattice, b: Lattice): Matrix[] {
  const G = metricTensor(a).data;
  const B = b.basis.data;
  const s = Math.cbrt(Math.abs(determinant(a.basis) / determinant(b.basis)));
  const inv = inverse3x3(b.basis).data; // columns: reciprocal vectors
  const lengths = [0, 1, 2].map((i) => Math.sqrt(G[4 * i]));

  // Lattice vectors of b up to the longest length needed: |n_j| <= |v| |b*_j|.
  const reach = (Math.max(...lengths) * (1 + LENGTH_TOL)) / s;
  const max = [0, 1, 2].map((j) => Math.floor(reach * Math.hypot(inv[j], inv[3 + j], inv[6 + j]) + 1e-9));
  const candidates: { n: number[]; v: number[]; length: number; misfit: number }[][] = [[], [], []];
  for (let h = -max[0]; h <= max[0]; h++)
    for (let k = -max[1]; k <= max[1]; k++)
      for (let l = -max[2]; l <= max[2]; l++) {
        const v = [0, 1, 2].map((c) => s * (h * B[c] + k * B[3 + c] + l * B[6 + c]));
        const length = Math.hypot(v[0], v[1], v[2]);
        lengths.forEach((target, i) => {
          const misfit = Math.abs(length / target - 1);
          if (misfit <= LENGTH_TOL) candidates[i].push({ n: [h, k, l], v, length, misfit });
        });
      }

  const degrees = (cos: number) => (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  /** |angle between b's vectors u, w − angle between a's vectors i, j|, degrees. */
  const angleMisfit = (u: (typeof candidates)[0][0], w: (typeof candidates)[0][0], i: number, j: number) =>
    Math.abs(
      degrees((u.v[0] * w.v[0] + u.v[1] * w.v[1] + u.v[2] * w.v[2]) / (u.length * w.length)) -
        degrees(G[3 * i + j] / (lengths[i] * lengths[j])),
    );

  const found: { U: Matrix; misfit: number }[] = [];
  for (const u of candidates[0])
    for (const v of candidates[1]) {
      const uv = angleMisfit(u, v, 0, 1);
      if (uv > ANGLE_TOL) continue;
      for (const w of candidates[2]) {
        const uw = angleMisfit(u, w, 0, 2);
        if (uw > ANGLE_TOL) continue;
        const vw = angleMisfit(v, w, 1, 2);
        if (vw > ANGLE_TOL) continue;
        const U = createMatrix(3, 3, [...u.n, ...v.n, ...w.n]);
        if (Math.abs(Math.abs(determinant(U)) - 1) > 1e-6) continue; // not a basis of b
        found.push({
          U,
          misfit: u.misfit + v.misfit + w.misfit + ((uv + uw + vw) * Math.PI) / 180,
        });
      }
    }
  return found.sort((x, y) => x.misfit - y.misfit).map((m) => m.U);
}

/**
 * Whether every site of `a` has a same-species site of `b` (shifted by `t`)
 * within `tolerance`. Stops at the first that has none, which for a wrong
 * placement is nearly always one of the first few: much cheaper than the full
 * cost matrix of assignSites.
 */
function everySiteHasPartner(
  a: Structure,
  b: Structure,
  t: number[],
  G: Float64Array,
  recip: ReturnType<typeof reciprocalNormsFromMetric>,
  tolerance: number,
): boolean {
  const cap = tolerance * tolerance * (1 + 1e-9);
  return a.sites.every(({ species, frac: f }) =>
    b.sites.some(
      ({ species: other, frac: g }) =>
        other.symbol === species.symbol &&
        micDistanceSquared(g[0] + t[0] - f[0], g[1] + t[1] - f[1], g[2] + t[2] - f[2], G, recip) <= cap,
    ),
  );
}

/**
 * Match two structures by their symmetry-normalized primitive cells, like
 * pymatgen's `StructureMatcher`: the lattices must agree within 20 % in length
 * and 5° in angle after scaling to the same volume (so a compressed crystal
 * still matches, but polymorphs do not), and every atom must then lie within
 * `tolerance` (Å, in structureA's cell) of an atom of the same species.
 */
export async function matchStructures(
  structureA: Structure,
  structureB: Structure,
  tolerance = 0.3,
  symprec = 1e-4,
): Promise<StructureMatchResult> {
  const reducedA = reducedComposition(composition(structureA));
  const reducedB = reducedComposition(composition(structureB));

  if (!sameComposition(reducedA, reducedB)) {
    return noMatch();
  }

  const [symmetryA, symmetryB] = await Promise.all([
    getSymmetry(structureA, symprec),
    getSymmetry(structureB, symprec),
  ]);

  if (symmetryA.primitive.sites.length !== symmetryB.primitive.sites.length) {
    return noMatch();
  }

  if (symmetryA.primitive.sites.length === 0) {
    return {
      matches: true,
      rms: 0,
      maxDistance: 0,
      distances: new Float64Array(),
    };
  }

  const a = canonicalize(onReducedCell(symmetryA.primitive));
  const b = canonicalize(onReducedCell(symmetryB.primitive));
  const G = metricTensor(a.lattice).data;
  const recip = reciprocalNormsFromMetric(G);

  for (const U of latticeMappings(a.lattice, b.lattice)) {
    const candidate = onBasis(b, a.lattice, U);
    // As placed first, then the shifts that put an atom on one of a's (the
    // origins of two standardized primitives can differ).
    for (const t of [[0, 0, 0], ...candidateTranslations(a, candidate)]) {
      if (!everySiteHasPartner(a, candidate, t, G, recip, tolerance)) continue;
      const result = assignSites(a, translateStructure(candidate, t), tolerance);
      // assignSites can still pair two atoms beyond the tolerance (two of a's sharing one partner)
      if (result === null || result.maxDistance > tolerance) continue;
      return {
        matches: true,
        rms: result.rms,
        maxDistance: result.maxDistance,
        distances: result.distances,
      };
    }
  }

  return noMatch();
}
