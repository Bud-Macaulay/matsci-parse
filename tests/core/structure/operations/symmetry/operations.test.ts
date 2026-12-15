import { describe, it, expect } from "vitest";
import {
  analyzeStructure,
  spaceGroupOperations,
  symmetryOperations,
} from "@/core/structure/operations/symmetry/spglib";
import type { Structure } from "@/core/structure/structure";
import { fromPOSCAR } from "@/core/io/poscar";

import { ALL_STRUCTURES, type StructureName } from "../../../../fixtures/structures";

const centred = (x: number) => x - Math.round(x);

/** Does x' = R·x + t (R row-major) send every site onto a site of the same species? */
function mapsOntoItself(s: Structure, rotation: number[], t: number[], tol = 1e-4): boolean {
  return s.sites.every((site) => {
    const f = site.frac;
    const image = [0, 1, 2].map(
      (i) => rotation[3 * i] * f[0] + rotation[3 * i + 1] * f[1] + rotation[3 * i + 2] * f[2] + t[i],
    );
    return s.sites.some(
      (other) =>
        other.species.symbol === site.species.symbol &&
        image.every((x, i) => Math.abs(centred(x - other.frac[i])) < tol),
    );
  });
}

describe("space-group operations (row-major)", () => {
  it.each(Object.entries(ALL_STRUCTURES) as [StructureName, Structure][])(
    "every operation maps the crystal onto itself: %s",
    async (_, s) => {
      const ops = await spaceGroupOperations(s);
      expect(ops.length).toBeGreaterThan(0);
      for (const op of ops) expect(mapsOntoItself(s, op.rotation, op.translation)).toBe(true);
    },
  );

  it("are moyo's column-major rotations transposed", async () => {
    // Primitive (fcc) diamond: its fractional rotations are not orthogonal, so R and Rᵀ differ.
    const s = fromPOSCAR(
      "Si\n1.0\n0 2.715 2.715\n2.715 0 2.715\n2.715 2.715 0\nSi\n2\nDirect\n0 0 0\n0.25 0.25 0.25\n",
    );
    const ds = await analyzeStructure(s);
    const ops = symmetryOperations(ds);
    ops.forEach((op, k) => {
      const c = ds.operations[k].rotation;
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++) expect(op.rotation[3 * i + j]).toBe(c[3 * j + i]);
    });
    // Read row-major, most of diamond's operations are not symmetries (the bug this guards).
    const rowMajorValid = ds.operations.filter((op) =>
      mapsOntoItself(s, Array.from(op.rotation), Array.from(op.translation)),
    ).length;
    expect(ds.operations.length).toBe(48);
    expect(rowMajorValid).toBe(12);
  });
});
