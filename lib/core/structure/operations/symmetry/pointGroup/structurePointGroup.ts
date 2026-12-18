import type { Structure } from "../../../structure";
import { cartesian } from "../../../../site/cartesian";
import { minimumImageDisplacement } from "../../distance/minimumImageDisplacement";
import {
  pointGroup,
  type PointGroupOptions,
  type PointGroupResult,
} from "./pointGroup";

export interface StructurePointGroupOptions extends PointGroupOptions {
  /** Sites to include (default: all), e.g. one molecule of a molecular
   * crystal or a cluster around a defect. */
  indices?: readonly number[];
}

/**
 * Point group of a structure's sites, or of a subset of them, labelled by
 * element symbol.
 *
 * A molecule (a structure with a `moleculeBox`) is used as is. In a periodic
 * cell each site is first moved to its image nearest the first site, which
 * unwraps any subset smaller than half the cell.
 */
export function structurePointGroup(
  structure: Structure,
  options: StructurePointGroupOptions = {},
): PointGroupResult {
  const { indices = structure.sites.map((_, i) => i), ...rest } = options;
  const sites = indices.map((i) => structure.sites[i]);
  const positions: number[][] = sites.map((site) =>
    Array.from(cartesian(structure.lattice, site)),
  );

  if (!structure.moleculeBox && positions.length > 1) {
    const first = positions[0];
    for (let i = 1; i < positions.length; i++) {
      const d = minimumImageDisplacement(
        structure.lattice,
        [0, 1, 2].map((k) => positions[i][k] - first[k]),
      );
      positions[i] = [first[0] + d[0], first[1] + d[1], first[2] + d[2]];
    }
  }
  return pointGroup(
    positions,
    sites.map((site) => site.species.symbol),
    rest,
  );
}
