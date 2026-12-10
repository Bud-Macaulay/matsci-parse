import { Matrix, createMatrix } from "../matrix";
import { mul } from "./mul";

/** Rotation by `angle` (radians, counter-clockwise looking down the axis)
 * about the x, y or z axis, acting on column vectors (v′ = R·v).
 * @param axis - "x", "y" or "z".
 * @param angle - Angle in radians.
 * @returns The 3×3 rotation matrix. */
export function axisRotation(axis: "x" | "y" | "z", angle: number): Matrix {
  const c = Math.cos(angle);
  const s = Math.sin(angle);

  switch (axis) {
    case "x":
      return createMatrix(3, 3, [1, 0, 0, 0, c, -s, 0, s, c]);
    case "y":
      return createMatrix(3, 3, [c, 0, s, 0, 1, 0, -s, 0, c]);
    case "z":
      return createMatrix(3, 3, [c, -s, 0, s, c, 0, 0, 0, 1]);
  }
}

/** Rotation by the proper Euler angles φ, θ, ψ in the z-x-z convention:
 * R = Rz(ψ)·Rx(θ)·Rz(φ), acting on column vectors (first φ about z, then θ
 * about x, then ψ about z, all about the fixed axes).
 * @param phi - First rotation about z (radians).
 * @param theta - Rotation about x (radians).
 * @param psi - Last rotation about z (radians).
 * @returns The 3×3 rotation matrix. */
export function eulerRotation(phi: number, theta: number, psi: number): Matrix {
  return mul(axisRotation("z", psi), mul(axisRotation("x", theta), axisRotation("z", phi)));
}
