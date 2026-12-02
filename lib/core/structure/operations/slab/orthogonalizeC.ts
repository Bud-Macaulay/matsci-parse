import { createLattice } from "@/core/lattice/lattice";
import { cross } from "@/core/matrix/operations/vector/cross";
import { dot } from "@/core/matrix/operations/vector/dot";
import { norm } from "@/core/matrix/operations/vector/norm";
import { cartesian } from "@/core/site/cartesian";
import { fractional } from "@/core/site/fractional";
import { wrapFrac } from "@/core/math/numeric";
import type { Structure } from "../../structure";
import { EPSILON } from "@/core/math/constants";

/**
 * Make c perpendicular to the a-b plane: c becomes its component along the
 * a×b normal (same height, so the same vacuum gap). Every atom keeps its
 * Cartesian position; the a and b fractions are wrapped into [0, 1).
 *
 * This changes how the cell repeats along c (an image above is no longer
 * offset sideways), so it is only meaningful for a slab with vacuum: there
 * nothing interacts across the gap, and the surface plane is unchanged.
 *
 * @param structure - A slab whose a and b span the surface plane.
 * @returns A new Structure with c along the surface normal.
 */
export function orthogonalizeC(structure: Structure): Structure {
  const b = structure.lattice.basis.data;
  const a1 = new Float64Array([b[0], b[1], b[2]]);
  const a2 = new Float64Array([b[3], b[4], b[5]]);
  const c = new Float64Array([b[6], b[7], b[8]]);
  const n = cross(a1, a2);
  const nLen = norm(n);
  if (nLen < EPSILON) throw new Error("a and b are parallel");
  // c's component along the normal (keeps c on the same side, so the cell stays right-handed).
  const along = dot(c, n) / (nLen * nLen);
  if (Math.abs(along) * nLen < EPSILON) {
    throw new Error("c lies in the a-b plane");
  }
  const lattice = createLattice([
    ...a1,
    ...a2,
    n[0] * along,
    n[1] * along,
    n[2] * along,
  ]);
  return {
    ...structure,
    lattice,
    sites: structure.sites.map((site) => {
      const f = fractional(lattice, cartesian(structure.lattice, site));
      return {
        ...site,
        frac: new Float64Array([wrapFrac(f[0]), wrapFrac(f[1]), f[2]]),
      };
    }),
  };
}
