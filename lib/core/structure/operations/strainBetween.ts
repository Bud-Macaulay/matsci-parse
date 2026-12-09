import type { Lattice } from "../../lattice/lattice";
import { createMatrix, identity, type Matrix } from "../../matrix/matrix";
import { add } from "../../matrix/operations/add";
import { determinant } from "../../matrix/operations/determinant";
import { eigh } from "../../matrix/operations/eigen/eigh";
import { inverse3x3 } from "../../matrix/operations/inverse/inverse3x3";
import { mul } from "../../matrix/operations/mul";
import { scale } from "../../matrix/operations/scale";
import { sub } from "../../matrix/operations/sub";
import { transpose } from "../../matrix/operations/transpose";
import type { Structure } from "../structure";

/**
 * How one cell is deformed into another, in every common strain measure.
 *
 * All tensors are 3x3, Cartesian. F maps reference vectors to deformed ones
 * (v' = F v), the convention of {@link applyStrain}: `applyStrain(s, ε)`
 * deforms by F = I + ε, so `strainBetween(s, applyStrain(s, ε)).F` is I + ε.
 */
export interface CellStrain {
  /** Deformation gradient F = B₁ᵀ B₀⁻ᵀ (B: lattice vectors as rows). */
  F: Matrix;
  /** Rotation R of the polar decomposition F = R U (proper: det R = 1). */
  rotation: Matrix;
  /** Right stretch U = √(FᵀF), symmetric positive definite (reference frame). */
  stretch: Matrix;
  /** Green–Lagrange strain E = ½(FᵀF − I): exact at any size, blind to rotation. */
  greenLagrange: Matrix;
  /** Biot strain U − I: stretch minus one along each principal direction. */
  biot: Matrix;
  /** Hencky (logarithmic) strain ln U: additive for successive deformations. */
  hencky: Matrix;
  /**
   * Infinitesimal strain ½(F + Fᵀ) − I: the textbook small-strain tensor,
   * only meaningful when the strain and the rotation are both small.
   */
  smallStrain: Matrix;
  /** Volumetric strain det F − 1 (relative volume change). */
  volumetric: number;
  /** Von Mises equivalent strain √(⅔ e:e) of the deviatoric Hencky strain e. */
  vonMises: number;
  /**
   * Principal stretches λ (ascending; λ − 1 is the principal Biot strain)
   * and their directions, unit vectors in the reference frame (rows).
   */
  principal: { stretches: [number, number, number]; directions: Matrix };
}

/** Deformation gradient F with deformed = F · reference for every lattice
 * vector: F = B₁ᵀ B₀⁻ᵀ, B the lattice vectors as rows.
 *
 * The two cells must use the same choice of lattice vectors: row i of the
 * deformed basis is the image of row i of the reference (e.g. a cell before
 * and after a relaxation or under pressure). Cells with a different setting
 * (one a supercell or a reduced cell of the other) give a meaningless F.
 * @throws If det F ≤ 0 (the deformed cell is inverted or degenerate). */
export function deformationGradient(
  reference: { lattice: Lattice },
  deformed: { lattice: Lattice },
): Matrix {
  const F = mul(
    transpose(deformed.lattice.basis),
    transpose(inverse3x3(reference.lattice.basis)),
  );
  if (!(determinant(F) > 0)) {
    throw new Error(
      "deformationGradient: det F must be positive (the deformed cell is inverted or degenerate; are the lattice vectors in the same order and handedness?)",
    );
  }
  return F;
}

/** f applied to the eigenvalues of a symmetric matrix: V f(Λ) Vᵀ. */
function spectral(
  values: ArrayLike<number>,
  vectors: Matrix,
  f: (x: number) => number,
): Matrix {
  const out = createMatrix(3, 3);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++)
        s += vectors.data[3 * i + k] * f(values[k]) * vectors.data[3 * j + k];
      out.data[3 * i + j] = s;
    }
  return out;
}

/** The strain that deforms `reference`'s cell into `deformed`'s, in every
 * common measure (see {@link CellStrain}). Same-setting cells only, as for
 * {@link deformationGradient}. The inverse of {@link applyStrain}. */
export function strainBetween(
  reference: { lattice: Lattice },
  deformed: { lattice: Lattice },
): CellStrain {
  const F = deformationGradient(reference, deformed);
  const I = identity(3);
  const C = mul(transpose(F), F);
  // C is symmetric up to rounding; eigh rejects any asymmetry, so symmetrize.
  const Cs = scale(add(C, transpose(C)), 0.5);
  const { values, vectors } = eigh(Cs);
  const stretch = spectral(values, vectors, Math.sqrt);
  const rotation = mul(
    F,
    spectral(values, vectors, (x) => 1 / Math.sqrt(x)),
  );
  const hencky = spectral(values, vectors, (x) => 0.5 * Math.log(x));
  const trace = hencky.data[0] + hencky.data[4] + hencky.data[8];
  let dev2 = 0;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const e = hencky.data[3 * i + j] - (i === j ? trace / 3 : 0);
      dev2 += e * e;
    }
  return {
    F,
    rotation,
    stretch,
    greenLagrange: scale(sub(Cs, I), 0.5),
    biot: sub(stretch, I),
    hencky,
    smallStrain: sub(scale(add(F, transpose(F)), 0.5), I),
    volumetric: determinant(F) - 1,
    vonMises: Math.sqrt((2 / 3) * dev2),
    principal: {
      stretches: [
        Math.sqrt(values[0]),
        Math.sqrt(values[1]),
        Math.sqrt(values[2]),
      ],
      directions: transpose(vectors),
    },
  };
}

/** How far each atom moved beyond the cell's homogeneous deformation:
 * uᵢ = r₁ᵢ − F r₀ᵢ = B₁ᵀ (f₁ᵢ − f₀ᵢ), Cartesian Å in the deformed cell, the
 * fractional change taken to the nearest image in a periodic cell (as it is
 * stored in a molecule box). Zero for a uniform strain; the internal
 * relaxation for a relaxed cell.
 *
 * Sites correspond by index, as after a relaxation.
 * @throws If the site counts or species differ. */
export function internalDisplacements(
  reference: Structure,
  deformed: Structure,
): Float64Array[] {
  const n = reference.sites.length;
  if (deformed.sites.length !== n) {
    throw new Error(
      `internalDisplacements: ${n} sites in the reference, ${deformed.sites.length} in the deformed structure`,
    );
  }
  const B = deformed.lattice.basis.data;
  const periodic = !deformed.moleculeBox;
  return reference.sites.map((site, i) => {
    const other = deformed.sites[i];
    if (other.species.symbol !== site.species.symbol) {
      throw new Error(
        `internalDisplacements: site ${i} is ${site.species.symbol} in the reference, ${other.species.symbol} in the deformed structure`,
      );
    }
    const d = [0, 1, 2].map((k) => {
      const x = other.frac[k] - site.frac[k];
      return periodic ? x - Math.round(x) : x;
    });
    return new Float64Array(
      [0, 1, 2].map((c) => d[0] * B[c] + d[1] * B[3 + c] + d[2] * B[6 + c]),
    );
  });
}
