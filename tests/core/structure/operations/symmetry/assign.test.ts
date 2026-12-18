import { describe, it, expect } from "vitest";
import { createLattice } from "@/core/lattice/lattice";
import { assignSites } from "@/core/structure/operations/symmetry/assign";
import { makeStructure } from "../../../../helpers/structure";

describe("assignSites minimum image", () => {
  it("finds the nearest image in a strongly sheared cell", () => {
    // b = 5a + ŷ. B's site sits at Cartesian (2.6, 0.4, 0) from A's; its
    // nearest image is (−0.4, 0.4, 0), two cells back along a, |d| = √0.32.
    // A ±1 image search around the wrapped offset stops at 0.72 Å.
    const lattice = createLattice([1, 0, 0, 5, 1, 0, 0, 0, 1]);
    const a = makeStructure(lattice, [[0, 0, 0]]);
    const b = makeStructure(lattice, [[0.6, 0.4, 0]]);
    const r = assignSites(a as never, b as never)!;
    expect(r.distances[0]).toBeCloseTo(Math.sqrt(0.32), 9);
  });

  it("matches sites whose fractional coordinates differ by whole cells", () => {
    // The same position written as x = 1.95 and x = −0.05: two cells apart,
    // which a ±1 search on the raw difference cannot undo.
    const lattice = createLattice([4, 0, 0, 0, 4, 0, 0, 0, 4]);
    const a = makeStructure(lattice, [[1.95, 0.1, 0.1]]);
    const b = makeStructure(lattice, [[-0.05, 0.1, 0.1]]);
    const r = assignSites(a as never, b as never, 0.1);
    expect(r).not.toBeNull();
    expect(r!.distances[0]).toBeCloseTo(0, 9);
  });
});
