import { Structure } from "../../structure";
import { metricTensor } from "../../../lattice/metricTensor";

import { distanceSquared, micDistanceSquared, reciprocalNormsFromMetric } from "./utils";

export function getDistancesMatrix(structure: Structure): Float64Array[] {
  const n = structure.sites.length;

  const matrix: Float64Array[] = Array.from(
    { length: n },
    () => new Float64Array(n),
  );

  const G = metricTensor(structure.lattice).data;
  const recip = reciprocalNormsFromMetric(G);
  const sites = structure.sites;

  for (let i = 0; i < n; i++) {
    const a = sites[i].frac;

    for (let j = i + 1; j < n; j++) {
      const b = sites[j].frac;
      const d0 = b[0] - a[0];
      const d1 = b[1] - a[1];
      const d2 = b[2] - a[2];
      // as getDistance: the minimum image, except in a molecule's box
      const d = Math.sqrt(
        structure.moleculeBox
          ? distanceSquared(Float64Array.of(d0, d1, d2), G)
          : micDistanceSquared(d0, d1, d2, G, recip),
      );

      matrix[i][j] = d;
      matrix[j][i] = d;
    }
  }

  return matrix;
}
