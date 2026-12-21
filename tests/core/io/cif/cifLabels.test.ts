import { describe, expect, it } from "vitest";
import { fromCIF } from "@/core/io/cif";

// Brookite (COD 9009087): the atom sites have a label but no _atom_site_type_symbol.
const BROOKITE = `data_9009087
_cell_angle_alpha                90
_cell_angle_beta                 90
_cell_angle_gamma                90
_cell_length_a                   9.184
_cell_length_b                   5.447
_cell_length_c                   5.145
loop_
_symmetry_equiv_pos_as_xyz
x,y,z
x,1/2-y,1/2+z
-x,1/2+y,1/2-z
1/2-x,1/2+y,z
1/2+x,1/2-y,-z
1/2+x,y,1/2-z
1/2-x,-y,1/2+z
-x,-y,-z
loop_
_atom_site_label
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Ti 0.12900 0.09720 -0.13710
O1 0.01010 0.14860 0.18240
O2 0.23040 0.11300 -0.46290
`;

const withLabels = (labels: string[]) =>
  `data_x
_cell_length_a 5
_cell_length_b 5
_cell_length_c 5
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
${labels.map((label, i) => `${label} ${i / 10} 0 0`).join("\n")}
`;

const symbols = (cif: string) => fromCIF(cif).sites.map((s) => s.species.symbol as string);

describe("fromCIF without _atom_site_type_symbol", () => {
  it("takes the element from the label", () => {
    const structure = fromCIF(BROOKITE);
    expect(structure.sites).toHaveLength(24);
    expect(symbols(BROOKITE).filter((s) => s === "Ti")).toHaveLength(8);
    expect(symbols(BROOKITE).filter((s) => s === "O")).toHaveLength(16);
  });

  it("reads the longest element symbol at the start of the label", () => {
    expect(symbols(withLabels(["Ti", "O1", "Ca2a", "CA1", "Ow", "Co3", "C12", "NH4", "Lr1"]))).toEqual([
      "Ti", "O", "Ca", "Ca", "O", "Co", "C", "N", "Lr",
    ]);
  });

  it("throws for a label without an element", () => {
    expect(() => fromCIF(withLabels(["Xx9"]))).toThrow(/no element in the atom site label "Xx9"/);
  });

  it("prefers _atom_site_type_symbol", () => {
    const cif = withLabels(["Ca1"]).replace("_atom_site_label", "_atom_site_label\n_atom_site_type_symbol").replace("Ca1 ", "Ca1 C ");
    expect(symbols(cif)).toEqual(["C"]);
  });
});

describe("CIF capitals", () => {
  const cif = (types: string[], ops: string[]) =>
    ["data_x", "_cell_length_a 5", "_cell_length_b 5", "_cell_length_c 5",
      "_cell_angle_alpha 90", "_cell_angle_beta 90", "_cell_angle_gamma 90",
      "loop_", "_symmetry_equiv_pos_as_xyz", ...ops.map((o) => `'${o}'`),
      "loop_", "_atom_site_label", "_atom_site_type_symbol",
      "_atom_site_fract_x", "_atom_site_fract_y", "_atom_site_fract_z",
      ...types.map((t, i) => `X${i} ${t} 0.${i + 1} 0.2 0.3`), ""].join("\n");
  const symbols = (types: string[]) =>
    fromCIF(cif(types, ["x,y,z"])).sites.map((s) => s.species.symbol);

  it("reads type symbols in capitals, with charges", () => {
    expect(symbols(["CL", "NA1+", "FE3+", "O2-", "Og", "C", "CA"])).toEqual(
      ["Cl", "Na", "Fe", "O", "Og", "C", "Ca"],
    );
  });

  it("applies symmetry operations in capitals", () => {
    const upper = fromCIF(cif(["Si"], ["X,Y,Z", "-X, 1/2+Y, -Z"]));
    const lower = fromCIF(cif(["Si"], ["x,y,z", "-x, 1/2+y, -z"]));
    expect(upper.sites).toHaveLength(2);
    expect(upper.sites.map((s) => [...s.frac])).toEqual(lower.sites.map((s) => [...s.frac]));
  });
});
