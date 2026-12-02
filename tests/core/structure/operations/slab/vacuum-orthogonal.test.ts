// Vacuum measured along the surface normal, and the `orthogonal` option (c made perpendicular to
// the surface), swept over every fixture structure and a set of planes.
import { describe, it, expect } from "vitest";
import { slabFromMillerIndex } from "@/core/structure/operations/slab/slabFromMillerIndex";
import { slabFromSites } from "@/core/structure/operations/slab/slabFromSites";
import {
  addVacuum,
  heightAlongNormal,
} from "@/core/structure/operations/slab/addVacuum";
import { orthogonalizeC } from "@/core/structure/operations/slab/orthogonalizeC";
import { getNeighborList } from "@/core/structure/operations/neighbors";
import { createLattice } from "@/core/lattice/lattice";
import type { Structure } from "@/core/structure/structure";
import { ALL_STRUCTURES } from "../../../../fixtures/structures";

const PLANES: [number, number, number][] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 1, 0],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
  [2, 1, 0],
  [2, 1, 1],
  [1, 2, 3],
  [1, -1, 0],
];
const VACUUM = 10;
const LAYERS = 2;

const rows = (s: Structure) => {
  const b = s.lattice.basis.data;
  return [0, 3, 6].map((i) => [b[i], b[i + 1], b[i + 2]]);
};
const dot = (u: number[], v: number[]) =>
  u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const cross = (u: number[], v: number[]) => [
  u[1] * v[2] - u[2] * v[1],
  u[2] * v[0] - u[0] * v[2],
  u[0] * v[1] - u[1] * v[0],
];
const unitNormal = (s: Structure) => {
  const [a, b] = rows(s);
  const n = cross(a, b);
  const l = Math.hypot(...n);
  return n.map((x) => x / l);
};
const cart = (s: Structure, i: number) => {
  const [a, b, c] = rows(s);
  const f = s.sites[i].frac;
  return [0, 1, 2].map((d) => f[0] * a[d] + f[1] * b[d] + f[2] * c[d]);
};

/**
 * Each site relative to site 0 in the cell's own surface frame: [along a, along b] (in units of
 * a and b) and the height along the normal (Å). The same for any rotation of the cell.
 */
function surfaceCoords(s: Structure): number[][] {
  const [a, b] = rows(s);
  const n = unitNormal(s);
  const aa = dot(a, a),
    bb = dot(b, b),
    ab = dot(a, b);
  const det = aa * bb - ab * ab;
  const origin = cart(s, 0);
  return s.sites.map((_, i) => {
    const d = cart(s, i).map((x, k) => x - origin[k]);
    const da = dot(d, a),
      db = dot(d, b);
    return [(da * bb - db * ab) / det, (db * aa - da * ab) / det, dot(d, n)];
  });
}

/** The empty gap along the normal between the slab's top and the next copy's bottom. */
function gapAlongNormal(s: Structure): number {
  const n = unitNormal(s);
  const zs = s.sites.map((_, i) => dot(cart(s, i), n));
  return heightAlongNormal(s) - (Math.max(...zs) - Math.min(...zs));
}

/** Each site's neighbour distances (sorted, rounded): its local environment. */
function environments(s: Structure, cutoff = 3.5): string[] {
  return getNeighborList(s, { cutoff }).map((ns) =>
    ns
      .map((n) => `${n.symbol}${n.distance.toFixed(5)}`)
      .sort()
      .join(" "),
  );
}

const cases = Object.entries(ALL_STRUCTURES).flatMap(([name, s]) =>
  PLANES.map((hkl) => ({ name, s: s as Structure, hkl })),
);

describe("slab vacuum along the surface normal, and orthogonal c", () => {
  it.each(cases)("$name ($hkl)", ({ s, hkl }) => {
    const [h, k, l] = hkl;
    const bare = slabFromMillerIndex(s, h, k, l, { layers: LAYERS });
    const tilted = slabFromMillerIndex(s, h, k, l, {
      layers: LAYERS,
      vacuum: VACUUM,
    });
    const upright = slabFromMillerIndex(s, h, k, l, {
      layers: LAYERS,
      vacuum: VACUUM,
      orthogonal: true,
    });

    // The vacuum adds exactly VACUUM to the height along the normal, and the gap is at least that.
    expect(heightAlongNormal(tilted)).toBeCloseTo(
      heightAlongNormal(bare) + VACUUM,
      8,
    );
    expect(gapAlongNormal(tilted)).toBeGreaterThanOrEqual(VACUUM - 1e-6);

    // Orthogonal: c ⟂ a, b; the same in-plane cell, height and gap; the same atoms.
    // (Each slab is rotated into its own standard frame, so compare frame-free quantities.)
    const [a, b, c] = rows(upright);
    expect(Math.abs(dot(c, a))).toBeLessThan(1e-8);
    expect(Math.abs(dot(c, b))).toBeLessThan(1e-8);
    const [ta, tb] = rows(tilted);
    expect(dot(a, a)).toBeCloseTo(dot(ta, ta), 8);
    expect(dot(b, b)).toBeCloseTo(dot(tb, tb), 8);
    expect(dot(a, b)).toBeCloseTo(dot(ta, tb), 8);
    expect(heightAlongNormal(upright)).toBeCloseTo(
      heightAlongNormal(tilted),
      8,
    );
    expect(gapAlongNormal(upright)).toBeGreaterThanOrEqual(VACUUM - 1e-6);
    expect(upright.sites.length).toBe(tilted.sites.length);

    // Atoms do not move: relative to site 0, each has the same height along the normal and the
    // same in-plane position up to whole a and b steps.
    const u = surfaceCoords(upright);
    const t = surfaceCoords(tilted);
    upright.sites.forEach((site, i) => {
      expect(site.species.symbol).toBe(tilted.sites[i].species.symbol);
      for (const f of site.frac) {
        expect(f).toBeGreaterThanOrEqual(-1e-12);
        expect(f).toBeLessThan(1);
      }
      expect(u[i][2]).toBeCloseTo(t[i][2], 8);
      for (const d of [0, 1]) {
        const step = u[i][d] - t[i][d];
        expect(Math.abs(step - Math.round(step))).toBeLessThan(1e-6);
      }
    });

    // Every atom keeps its local environment (nothing reaches across the vacuum in either cell).
    expect(environments(upright)).toEqual(environments(tilted));
  });

  it("orthogonal without vacuum is refused (it would change the bulk's periodicity)", () => {
    const s = ALL_STRUCTURES.cuFCC as Structure;
    expect(() => slabFromMillerIndex(s, 1, 1, 1, { orthogonal: true })).toThrow(
      /vacuum/,
    );
    expect(() => slabFromSites(s, 0, 1, 2, { orthogonal: true })).toThrow(
      /vacuum/,
    );
  });

  it("addVacuum on a tilted cell: the gap along the normal, not along c", () => {
    // c tilted 45° from the a-b normal: 10 Å of vacuum stretches c by 10·√2.
    const s: Structure = {
      lattice: createLattice([3, 0, 0, 0, 3, 0, 2, 0, 2]),
      sites: [{ species: { symbol: "Cu" }, frac: new Float64Array([0, 0, 0]) }],
    };
    const v = addVacuum(s, 10);
    expect(heightAlongNormal(v)).toBeCloseTo(12, 10);
    const c = rows(v)[2];
    expect(Math.hypot(...c)).toBeCloseTo(12 * Math.SQRT2, 10);
    const o = orthogonalizeC(v);
    expect(rows(o)[2]).toEqual([0, 0, expect.closeTo(12, 10)]);
  });

  it("slabFromSites: orthogonal c, atoms where they were", () => {
    const s = ALL_STRUCTURES.cuFCC as Structure;
    const tilted = slabFromSites(s, 0, 1, 2, { layers: 2, vacuum: VACUUM });
    const upright = slabFromSites(s, 0, 1, 2, {
      layers: 2,
      vacuum: VACUUM,
      orthogonal: true,
    });
    const [a, b, c] = rows(upright);
    expect(Math.abs(dot(c, a)) + Math.abs(dot(c, b))).toBeLessThan(1e-8);
    expect(environments(upright)).toEqual(environments(tilted));
    expect(gapAlongNormal(upright)).toBeGreaterThanOrEqual(VACUUM - 1e-6);
  });
});
