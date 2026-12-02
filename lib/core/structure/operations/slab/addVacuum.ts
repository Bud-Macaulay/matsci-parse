import { createMatrix } from "@/core/matrix/matrix";
import { cross } from "@/core/matrix/operations/vector/cross";
import { dot } from "@/core/matrix/operations/vector/dot";
import { norm } from "@/core/matrix/operations/vector/norm";
import { applyTransformationBasis } from "../applyTransformationBasis";
import type { Structure } from "../../structure";
import { EPSILON } from "@/core/math/constants";

/**
 * Height of the cell along the a×b normal: the slab period measured straight
 * out from the surface (|c| only when c is perpendicular to a and b).
 * @param structure - A structure whose a and b span the surface plane.
 * @returns The height in the lattice's length units.
 */
export function heightAlongNormal(structure: Structure): number {
  const b = structure.lattice.basis.data;
  const n = cross(
    new Float64Array([b[0], b[1], b[2]]),
    new Float64Array([b[3], b[4], b[5]]),
  );
  const nLen = norm(n);
  if (nLen < EPSILON) throw new Error("a and b are parallel");
  return Math.abs(dot(new Float64Array([b[6], b[7], b[8]]), n)) / nLen;
}

/**
 * Add vacuum along the c-axis by stretching the c-vector, so that the gap
 * measured along the surface normal (a×b) grows by `thickness`. For a tilted c
 * (e.g. an fcc (111) slab) the c-vector grows by more than `thickness`.
 * Atom Cartesian positions are preserved exactly.
 * @param structure - The input structure (a and b span the surface plane).
 * @param thickness - Vacuum thickness in the same length units as the lattice.
 * @returns A new Structure with extended c-vector.
 */
export function addVacuum(structure: Structure, thickness: number): Structure {
  if (thickness <= 0) return structure;

  const height = heightAlongNormal(structure);
  if (height < EPSILON) {
    throw new Error("c lies in the a-b plane");
  }

  const scale = (height + thickness) / height;
  const P = createMatrix(3, 3, [1, 0, 0, 0, 1, 0, 0, 0, scale]);

  return applyTransformationBasis(structure, P);
}
