import type { Lattice } from "../../../lattice/lattice";
import { metricTensor } from "../../../lattice/metricTensor";
import { fractional } from "../../../site/fractional";
import { micDisplacement } from "./utils";

/** The shortest periodic image of the Cartesian displacement d (Å) in
 * `lattice`: d + n·B minimised over all integer n, exact for any cell. */
export function minimumImageDisplacement(lattice: Lattice, d: ArrayLike<number>): Float64Array {
  const B = lattice.basis.data;
  const f = micDisplacement(fractional(lattice, Float64Array.from(d)), metricTensor(lattice).data);
  return Float64Array.from([0, 1, 2], (k) => f[0] * B[k] + f[1] * B[3 + k] + f[2] * B[6 + k]);
}
