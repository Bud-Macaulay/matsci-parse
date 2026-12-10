import { describe, expect, it } from "vitest";
import { axisRotation, eulerRotation } from "@/core/matrix/operations/rotation";
import { matVec } from "@/core/matrix/operations/vector/matVec";
import { mul } from "@/core/matrix/operations/mul";
import { determinant } from "@/core/matrix/operations/determinant";

const close = (a: ArrayLike<number>, b: number[]) => b.forEach((x, i) => expect(a[i]).toBeCloseTo(x, 14));

describe("axisRotation", () => {
  it("turns counter-clockwise about each axis", () => {
    close(matVec(axisRotation("z", Math.PI / 2), [1, 0, 0]), [0, 1, 0]);
    close(matVec(axisRotation("x", Math.PI / 2), [0, 1, 0]), [0, 0, 1]);
    close(matVec(axisRotation("y", Math.PI / 2), [0, 0, 1]), [1, 0, 0]);
  });

  it("is proper and orthogonal", () => {
    for (const axis of ["x", "y", "z"] as const) {
      const r = axisRotation(axis, 0.7);
      expect(determinant(r)).toBeCloseTo(1, 14);
      close(mul(r, axisRotation(axis, -0.7)).data, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    }
  });
});

describe("eulerRotation", () => {
  it("is Rz(psi) Rx(theta) Rz(phi)", () => {
    const [phi, theta, psi] = [0.3, -1.1, 2.4];
    const v = [0.2, -0.5, 0.9];
    const step = matVec(axisRotation("z", psi), matVec(axisRotation("x", theta), matVec(axisRotation("z", phi), v)));
    close(matVec(eulerRotation(phi, theta, psi), v), Array.from(step));
  });
});
