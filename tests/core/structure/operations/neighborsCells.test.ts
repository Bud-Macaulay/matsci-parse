// The binned neighbour search (getNeighborList) and its incremental update must give exactly what
// the exhaustive scan gives. The exhaustive scan is reached through a per-pair cutoff function
// (which the binned search does not handle), using the same radii-based cutoffs.
import { describe, expect, it } from "vitest";
import {
  getCovalentRadius,
  getNeighborList,
  updateNeighborList,
  type Neighbor,
  type Structure,
} from "@/main";
import { createLattice } from "@/core/lattice/lattice";
import { createMatrix } from "@/core/matrix/matrix";

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function structure(basis: number[], fracs: number[][], symbols: string[]): Structure {
  return {
    lattice: createLattice(createMatrix(3, 3, basis)),
    sites: fracs.map((f, i) => ({ species: { symbol: symbols[i % symbols.length] }, frac: Float64Array.from(f) })),
  } as Structure;
}

/** The same cutoffs as the default, as a function: forces the exhaustive scan. */
const exhaustive = (s: Structure, skin = 0.3) => {
  const r = s.sites.map((x) => getCovalentRadius(x.species.symbol) ?? undefined);
  return getNeighborList(s, {
    cutoff: (i, j) => (r[i] === undefined || r[j] === undefined ? undefined : r[i]! + r[j]! + skin),
  });
};

/** Comparable form: rows of "index|image|distance (rounded)". */
const norm = (list: Neighbor[][]) =>
  list.map((row) => row.map((n) => `${n.index}|${n.image.join(",")}|${n.distance.toFixed(9)}`));

const cases: [string, Structure][] = (() => {
  const r = rng(7);
  const random = (n: number, side: number) =>
    structure([side, 0, 0, 0, side, 0, 0, 0, side], Array.from({ length: n }, () => [r(), r(), r()]), ["C", "N", "O", "Co"]);
  return [
    ["random cluster, 300 atoms (molecule-like box)", random(300, 12)],
    ["random, dense, 400 atoms", random(400, 9)],
    ["Si primitive: cutoff larger than the cell, self-images", structure([0, 2.7155, 2.7155, 2.7155, 0, 2.7155, 2.7155, 2.7155, 0], [[0, 0, 0], [0.25, 0.25, 0.25]], ["Si"])],
    ["strongly skewed cell", structure([4, 0, 0, 3.5, 2, 0, 1, 1.5, 3], Array.from({ length: 40 }, () => [r(), r(), r()]), ["Si", "O"])],
    // −1e-17 − floor(−1e-17) rounds to exactly 1: the wrap must keep stored = wrapped + shift.
    ["tiny negative coordinates (rounding at the cell face)", structure([3, 0, 0, 0, 3, 0, 0, 0, 3], [[-1e-17, 0.5, 0.5], [0.5, -1e-17, 0.5], [0.5, 0.5, 0.5]], ["Na", "Cl"])],
    ["coordinates outside [0, 1)", structure([5, 0, 0, 0, 5, 0, 0, 0, 5], Array.from({ length: 50 }, () => [r() * 3 - 1, r() * 3 - 1, r() * 3 - 1]), ["Ti", "O"])],
  ];
})();

describe("binned neighbour search = exhaustive scan", () => {
  for (const [name, s] of cases)
    it(name, () => {
      expect(norm(getNeighborList(s))).toEqual(norm(exhaustive(s)));
    });

  it("a global cutoff larger than the cell", () => {
    const [, si] = cases[2];
    const fast = getNeighborList(si, { cutoff: 6 });
    const slow = getNeighborList(si, { cutoff: () => 6 });
    expect(norm(fast)).toEqual(norm(slow));
    expect(fast[0].length).toBeGreaterThan(20);
  });
});

describe("updateNeighborList = a full recompute after moving sites", () => {
  const [, base] = cases[1];
  const move = (s: Structure, moves: [number, number[]][]) => ({
    ...s,
    sites: s.sites.map((x, i) => {
      const d = moves.find(([k]) => k === i)?.[1];
      return d ? { ...x, frac: Float64Array.from(x.frac, (f, k) => f + d[k]) } : x;
    }),
  });
  it("one site moved a little", () => {
    const before = getNeighborList(base);
    const after = move(base, [[5, [0.02, -0.01, 0.03]]]);
    const updated = updateNeighborList(after, before, [5]);
    expect(norm(updated)).toEqual(norm(getNeighborList(after)));
    // Rows that did not involve site 5 are the very same arrays.
    const untouched = before.findIndex((row, k) => k !== 5 && !row.some((n) => n.index === 5) && !updated[5].some((n) => n.index === k));
    expect(updated[untouched]).toBe(before[untouched]);
  });
  it("several sites, across the cell boundary", () => {
    const before = getNeighborList(base);
    const after = move(base, [[1, [0.9, 0, 0]], [2, [0, -0.7, 0.2]], [3, [0.1, 0.1, 0.1]]]);
    expect(norm(updateNeighborList(after, before, [1, 2, 3]))).toEqual(norm(getNeighborList(after)));
  });
});
