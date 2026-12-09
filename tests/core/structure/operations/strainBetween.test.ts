import { describe, it, expect } from "vitest";
import { createLattice } from "@/core/lattice/lattice";
import { createMatrix, type Matrix } from "@/core/matrix/matrix";
import { applyStrain } from "@/core/structure/operations/applyStrain";
import {
  deformationGradient,
  internalDisplacements,
  strainBetween,
} from "@/core/structure/operations/strainBetween";
import type { Structure } from "@/core/structure/structure";

// Triclinic, so no symmetry hides a wrong transpose.
const structure: Structure = {
  lattice: createLattice([4.1, 0, 0, 0.6, 3.9, 0, -0.4, 0.8, 5.2]),
  sites: [
    { species: { symbol: "Na" }, frac: new Float64Array([0.1, 0.2, 0.3]) },
    { species: { symbol: "Cl" }, frac: new Float64Array([0.6, 0.45, 0.98]) },
  ],
};

const m3 = (data: number[]) => createMatrix(3, 3, data);
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** Deform by F (not I + ε), i.e. applyStrain with ε = F − I. */
const deform = (F: number[]) =>
  applyStrain(structure, m3(F.map((x, i) => x - I[i]!)));
const expectMatrix = (m: Matrix, want: ArrayLike<number>, digits = 12) =>
  Array.from(m.data).forEach((x, i) => expect(x).toBeCloseTo(want[i]!, digits));
const rotZ = (deg: number) => {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};
const matmul = (a: number[], b: number[]) =>
  Array.from({ length: 9 }, (_, k) => {
    const i = Math.floor(k / 3);
    const j = k % 3;
    return (
      a[3 * i]! * b[j]! + a[3 * i + 1]! * b[3 + j]! + a[3 * i + 2]! * b[6 + j]!
    );
  });

describe("strainBetween", () => {
  it("inverts applyStrain: F = I + ε, also for a non-symmetric ε", () => {
    const e = [0.02, 0.008, -0.01, 0.002, -0.015, 0.006, -0.004, 0.001, 0.01];
    const r = strainBetween(structure, applyStrain(structure, m3(e)));
    expectMatrix(
      r.F,
      e.map((x, i) => x + I[i]!),
    );
    // The small-strain tensor is the symmetric part of ε.
    expectMatrix(
      r.smallStrain,
      e.map((x, i) => (x + e[3 * (i % 3) + Math.floor(i / 3)]!) / 2),
    );
  });

  it("a pure rotation is no strain in the finite measures", () => {
    const R = rotZ(30);
    const r = strainBetween(structure, deform(R));
    expectMatrix(r.rotation, R);
    expectMatrix(r.stretch, I);
    for (const t of [r.greenLagrange, r.biot, r.hencky])
      expectMatrix(t, Array(9).fill(0));
    expect(r.volumetric).toBeCloseTo(0, 12);
    expect(r.vonMises).toBeCloseTo(0, 12);
    // ... while the small-strain tensor wrongly reports cos 30° − 1 on the diagonal.
    expect(r.smallStrain.data[0]).toBeCloseTo(Math.cos(Math.PI / 6) - 1, 12);
  });

  it("uniform 2%: Hencky ln 1.02 on the diagonal, no shear, no von Mises strain", () => {
    const r = strainBetween(structure, deform(I.map((x) => x * 1.02)));
    expectMatrix(
      r.hencky,
      I.map((x) => x * Math.log(1.02)),
    );
    expectMatrix(
      r.greenLagrange,
      I.map((x) => x * ((1.02 ** 2 - 1) / 2)),
    );
    expect(r.volumetric).toBeCloseTo(1.02 ** 3 - 1, 12);
    expect(r.vonMises).toBeCloseTo(0, 12);
    r.principal.stretches.forEach((l) => expect(l).toBeCloseTo(1.02, 12));
  });

  it("uniaxial 5% along x: principal stretch and direction, von Mises 2h/3", () => {
    const r = strainBetween(structure, deform([1.05, 0, 0, 0, 1, 0, 0, 0, 1]));
    expect(r.principal.stretches[0]).toBeCloseTo(1, 12);
    expect(r.principal.stretches[1]).toBeCloseTo(1, 12);
    expect(r.principal.stretches[2]).toBeCloseTo(1.05, 12);
    // The largest stretch is along ±x.
    expect(Math.abs(r.principal.directions.data[6])).toBeCloseTo(1, 12);
    expect(r.vonMises).toBeCloseTo((2 / 3) * Math.log(1.05), 12);
  });

  it("splits stretch-then-rotate into R and U, with F = R U", () => {
    const U = [1.03, 0.01, 0, 0.01, 0.98, 0.02, 0, 0.02, 1.01]; // symmetric, positive definite
    const R = rotZ(-17);
    const r = strainBetween(structure, deform(matmul(R, U)));
    expectMatrix(r.rotation, R);
    expectMatrix(r.stretch, U);
    expect(r.principal.stretches[0]).toBeLessThanOrEqual(
      r.principal.stretches[1],
    );
    expect(r.principal.stretches[1]).toBeLessThanOrEqual(
      r.principal.stretches[2],
    );
  });

  it("Hencky strains of coaxial deformations add", () => {
    const a = [1.04, 0, 0, 0, 0.97, 0, 0, 0, 1.01];
    const b = [1.02, 0, 0, 0, 1.03, 0, 0, 0, 0.99];
    const step1 = deform(a);
    const step2 = applyStrain(step1, m3(b.map((x, i) => x - I[i]!)));
    const h = (p: Structure, q: Structure) => strainBetween(p, q).hencky.data;
    const total = h(structure, step2);
    const parts = [h(structure, step1), h(step1, step2)];
    total.forEach((x, i) =>
      expect(x).toBeCloseTo(parts[0]![i]! + parts[1]![i]!, 12),
    );
  });

  it("refuses an inverted cell", () => {
    const flipped = {
      ...structure,
      lattice: createLattice([
        ...Array.from(structure.lattice.basis.data.slice(3, 6)),
        ...Array.from(structure.lattice.basis.data.slice(0, 3)),
        ...Array.from(structure.lattice.basis.data.slice(6, 9)),
      ]),
    };
    expect(() => deformationGradient(structure, flipped)).toThrow(/det F/);
  });
});

describe("internalDisplacements", () => {
  it("is zero for a homogeneous strain", () => {
    const e = m3([0.03, 0.01, 0, 0, -0.02, 0, 0.005, 0, 0.01]);
    for (const u of internalDisplacements(structure, applyStrain(structure, e)))
      u.forEach((x) => expect(x).toBeCloseTo(0, 12));
  });

  it("is the atom's move in the deformed cell, through the nearest image", () => {
    const strained = deform([1.02, 0, 0, 0, 1.02, 0, 0, 0, 1.02]);
    // Cl moves from c = 0.98 across the boundary to 0.02: +0.04 c, not −0.96 c.
    const moved: Structure = {
      ...strained,
      sites: [
        strained.sites[0]!,
        { ...strained.sites[1]!, frac: new Float64Array([0.6, 0.45, 0.02]) },
      ],
    };
    const [u0, u1] = internalDisplacements(structure, moved);
    u0!.forEach((x) => expect(x).toBeCloseTo(0, 12));
    const c = strained.lattice.basis.data.slice(6, 9);
    u1!.forEach((x, k) => expect(x).toBeCloseTo(0.04 * c[k]!, 12));
  });

  it("needs the same sites in the same order", () => {
    expect(() =>
      internalDisplacements(structure, {
        ...structure,
        sites: structure.sites.slice(1),
      }),
    ).toThrow(/2 sites in the reference, 1/);
    expect(() =>
      internalDisplacements(structure, {
        ...structure,
        sites: [structure.sites[1]!, structure.sites[0]!],
      }),
    ).toThrow(/site 0 is Na/);
  });
});
