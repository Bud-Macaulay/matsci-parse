import { describe, it, expect } from "vitest";
import { createLattice } from "@/core/lattice/lattice";
import { latticeCorrespondence } from "@/core/structure/operations/latticeCorrespondence";
import { strainBetween } from "@/core/structure/operations/strainBetween";
import type { Structure } from "@/core/structure/structure";

type V = [number, number, number];

/** A structure with lattice rows `rows` and one site at the origin. */
const cell = (rows: V[], symbol = "X"): Structure => ({
  lattice: createLattice(rows.flat()),
  sites: [{ species: { symbol }, frac: new Float64Array([0, 0, 0]) }],
});
/** v ↦ F v for each row. */
const deform = (F: number[], rows: V[]): V[] =>
  rows.map(
    (v) =>
      [0, 1, 2].map(
        (i) => F[3 * i]! * v[0] + F[3 * i + 1]! * v[1] + F[3 * i + 2]! * v[2],
      ) as V,
  );
const add = (...vs: [number, V][]): V =>
  [0, 1, 2].map((k) => vs.reduce((s, [c, v]) => s + c * v[k], 0)) as V;
const rotZ = (deg: number) => {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};
const expectClose = (a: ArrayLike<number>, b: ArrayLike<number>, digits = 9) =>
  Array.from(a).forEach((x, i) => expect(x).toBeCloseTo(b[i]!, digits));

// Triclinic: no symmetry, so exactly one correspondence.
const tri: V[] = [
  [4.1, 0, 0],
  [0.6, 3.9, 0],
  [-0.4, 0.8, 5.2],
];
const cubic = (a: number): V[] => [
  [a, 0, 0],
  [0, a, 0],
  [0, 0, a],
];

describe("latticeCorrespondence", () => {
  it("a triclinic cell matches itself without strain one way only, the identity", () => {
    const r = latticeCorrespondence(cell(tri), cell(tri));
    expect(r.variants).toHaveLength(1);
    expectClose(r.best.referenceMatrix.data, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expectClose(r.best.stretches, [1, 1, 1]);
    // |a| ≈ |b| here, so (b, a, −c) is also within the default 10%: a genuine,
    // strained alternative, ranked after the identity.
    expect(r.all).toHaveLength(2);
    expectClose(r.all[1]!.referenceMatrix.data, [0, 1, 0, 1, 0, 0, 0, 0, -1]);
    expect(r.all[1]!.hencky).toBeGreaterThan(0.08);
    // A tighter tolerance leaves only the identity.
    expect(
      latticeCorrespondence(cell(tri), cell(tri), { maxStretch: 0.05 }).all,
    ).toHaveLength(1);
  });

  it("two cubic cells: 24 equivalent variants (the cube's rotations)", () => {
    const r = latticeCorrespondence(cell(cubic(4)), cell(cubic(4.04)));
    expect(r.variants).toHaveLength(24);
    expectClose(r.best.stretches, [1.01, 1.01, 1.01]);
    // The tie-break prefers the identity.
    expectClose(r.best.referenceMatrix.data, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it("finds swapped and negated axes on a rotated, strained cell", () => {
    // Deformed vectors: F applied to (b, −a, a + c), F a rotation times a stretch.
    const U = [1.02, 0.01, 0, 0.01, 0.99, 0.005, 0, 0.005, 1.01];
    const R = rotZ(40);
    const F = [0, 1, 2].flatMap((i) =>
      [0, 1, 2].map((j) =>
        [0, 1, 2].reduce((s, k) => s + R[3 * i + k]! * U[3 * k + j]!, 0),
      ),
    );
    const relabelled: V[] = [
      tri[1]!,
      add([-1, tri[0]!]),
      add([1, tri[0]!], [1, tri[2]!]),
    ];
    const r = latticeCorrespondence(cell(tri), cell(deform(F, relabelled)));
    expect(r.variants).toHaveLength(1);
    expectClose(r.best.referenceMatrix.data, [0, 1, 0, -1, 0, 0, 1, 0, 1]);
    expectClose(r.best.F.data, F);
    // strainBetween on the returned pair recovers the stretch and the rotation.
    const s = strainBetween(r.reference, r.deformed);
    expectClose(s.stretch.data, U);
    expectClose(s.rotation.data, R);
  });

  it("hexagonal vs rhombohedral setting of the same lattice (index 3, both ways round)", () => {
    const a = 3;
    const c = 10;
    const hex: V[] = [
      [a, 0, 0],
      [-a / 2, (a * Math.sqrt(3)) / 2, 0],
      [0, 0, c],
    ];
    const [a1, a2, a3] = hex as [V, V, V];
    // Obverse rhombohedral primitive vectors.
    const rh: V[] = [
      add([2 / 3, a1], [1 / 3, a2], [1 / 3, a3]),
      add([-1 / 3, a1], [1 / 3, a2], [1 / 3, a3]),
      add([-1 / 3, a1], [-2 / 3, a2], [1 / 3, a3]),
    ];
    const up = latticeCorrespondence(cell(rh), cell(hex));
    expect(Math.round(Math.abs(det(up.best.referenceMatrix.data)))).toBe(3);
    expectClose(up.best.stretches, [1, 1, 1]);
    expect(up.reference.sites).toHaveLength(3);
    expect(up.deformed.sites).toHaveLength(1);

    const down = latticeCorrespondence(cell(hex), cell(rh));
    expect(Math.round(Math.abs(det(down.best.deformedMatrix.data)))).toBe(3);
    expectClose(down.best.referenceMatrix.data, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expectClose(down.best.stretches, [1, 1, 1]);
  });

  it("cubic perovskite to a √2×√2×2 tetragonal cell (index 4)", () => {
    const a = 3.9;
    const s1 = 1.01;
    const s2 = 0.98;
    const tet: V[] = [
      [a * s1, a * s1, 0],
      [-a * s1, a * s1, 0],
      [0, 0, 2 * a * s2],
    ];
    const r = latticeCorrespondence(cell(cubic(a)), cell(tet));
    expect(Math.round(det(r.best.referenceMatrix.data))).toBe(4);
    expectClose(r.best.stretches, [s2, s1, s1]);
    expect(r.variants).toHaveLength(24);
    expect(r.reference.sites).toHaveLength(4);
    const s = strainBetween(r.reference, r.deformed);
    expect(s.volumetric).toBeCloseTo(s1 * s1 * s2 - 1, 9);
  });

  it("refuses when nothing is within maxStretch", () => {
    expect(() =>
      latticeCorrespondence(cell(cubic(3)), cell(cubic(4.5))),
    ).toThrow(/no lattice correspondence/);
    // ... but finds it when allowed (4.5/3 is a 50% stretch: never; 3.3/3 is 10%).
    expect(() =>
      latticeCorrespondence(cell(cubic(3)), cell(cubic(3.3)), {
        maxStretch: 0.05,
      }),
    ).toThrow(/within ±0.05/);
    expect(
      latticeCorrespondence(cell(cubic(3)), cell(cubic(3.3)), {
        maxStretch: 0.11,
      }).best.stretches[0],
    ).toBeCloseTo(1.1, 9);
    expect(() =>
      latticeCorrespondence(cell(tri), cell(tri), { maxStretch: 0.3 }),
    ).toThrow(/maxStretch must be in/);
  });
});

function det(m: ArrayLike<number>): number {
  return (
    m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) -
    m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) +
    m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!)
  );
}
