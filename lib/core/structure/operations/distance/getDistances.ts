import { Structure } from "../../structure";
import { metricTensor } from "../../../lattice/metricTensor";

import { distanceSquared, micDistanceSquared, reciprocalNormsFromMetric } from "./utils";

export function getDistances(structure: Structure, idx: number): Float64Array {
  const n = structure.sites.length;
  const out = new Float64Array(n);

  const G = metricTensor(structure.lattice).data;
  const recip = reciprocalNormsFromMetric(G);
  const a = structure.sites[idx].frac;

  for (let j = 0; j < n; j++) {
    if (j === idx) {
      out[j] = 0;
      continue;
    }

    const b = structure.sites[j].frac;
    const d0 = b[0] - a[0];
    const d1 = b[1] - a[1];
    const d2 = b[2] - a[2];
    // as getDistance: the minimum image, except in a molecule's box
    out[j] = Math.sqrt(
      structure.moleculeBox
        ? distanceSquared(Float64Array.of(d0, d1, d2), G)
        : micDistanceSquared(d0, d1, d2, G, recip),
    );
  }

  return out;
}
