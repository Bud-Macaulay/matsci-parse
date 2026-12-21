import { fromParameters } from "../../lattice/create/fromParameters";
import { parameters } from "../../lattice/parameters";
import { Structure } from "../../structure/structure";
import {
  assertOrdered,
  type DisorderedStructure,
} from "../../structure/disordered";
import {
  createDisorderedSite,
  type DisorderedSite,
} from "../../site/disorder";
import {
  parseOperations,
  applyOperation,
} from "./symmetryOperations";
import { LineReader, moleculeBox } from "../helpers";
import { wrapFrac } from "../../math/numeric";
import { fractional } from "../../site/fractional";
import { SymbolToAtomicNumber } from "../../data/periodictable/atomicData";

function cleanValue(value: string | undefined): number {
  if (value === undefined) return NaN;

  const unquoted = value.replace(/^['"]+|['"]+$/g, "").trim();
  // remove uncertainty notation:
  // 5.432(1) -> 5.432
  return Number(unquoted.replace(/\(.+\)/, ""));
}

function tokenize(line: string): string[] {
  return line.match(/'[^']*'|"[^"]*"|\S+/g) ?? [];
}

function isSymOpHeader(header: string): boolean {
  const t = header.toLowerCase();
  return (
    t.includes("symmetry_equiv_pos") || t.includes("symop_operation_xyz")
  );
}

/** Fractional coordinates this close to 0 or 1 are folded to 0. Only to
 * absorb round-off: a larger value moves atoms (1e-3 of a 50 Å axis is
 * 0.05 Å). */
const EPS = 1e-6;

/** Occupancies within this of 1 count as fully occupied. */
const FULL_OCCU_TOL = 1e-3;

/** Total occupancy up to 1 + this is CIF rounding (e.g. 3 x 0.334) and is
 * renormalized to 1; anything above is rejected as overfilled. */
const OVERFILL_TOL = 1e-2;

function posKey(species: string, frac: number[]): string {
  // Duplicates are recognised to 1e-3: values that round to 1 are the same
  // site as those that round to 0.
  const w = frac.map((v) => {
    const r = Math.round(wrapFrac(v, EPS) * 1000) / 1000;
    return r === 1 ? 0 : r;
  });

  return `${species}:${w[0]},${w[1]},${w[2]}`;
}

/** Occupancy from a CIF value; "." / "?" (unknown) or missing means 1. */
function occupancyValue(raw: string | undefined): number {
  const v = cleanValue(raw);
  return Number.isFinite(v) ? v : 1;
}

function isPartialOccupancy(raw: string | undefined): boolean {
  return Math.abs(occupancyValue(raw) - 1) > FULL_OCCU_TOL;
}

/** The element of an _atom_site_type_symbol: strips oxidation-state/charge
 * suffixes ("Na1+" -> "Na", "O2-" -> "O") and reads any capitalisation
 * ("CL" -> "Cl", "FE3+" -> "Fe"). */
function cleanSpeciesSymbol(raw: string | undefined): string {
  if (raw === undefined) return "";
  const unquoted = raw.replace(/^['"]+|['"]+$/g, "").trim();
  const m = unquoted.match(/^([A-Z][a-z]?)/);
  if (m?.[1].length === 2) return m[1];
  return elementOfLabel(unquoted) ?? m?.[1] ?? unquoted;
}

/** An element up to Lr (Z ≤ 103): superheavy symbols are not read from
 * labels, where e.g. "NH4" (ammonium) would otherwise be nihonium. */
const isLabelElement = (symbol: string) => (SymbolToAtomicNumber.get(symbol) ?? Infinity) <= 103;

/** The element of an atom site label ("O1" → "O", "Ca2a" → "Ca", "CA1" →
 * "Ca", "Ow" → "O", "NH4" → "N"): the longest element symbol at its start,
 * or null. */
function elementOfLabel(label: string): string | null {
  // hot for label-only files: character checks, no regexes
  let i = 0;
  while (label[i] === "'" || label[i] === '"') i++;
  const isLetter = (k: number) => ((label.charCodeAt(k) | 32) - 97) >>> 0 < 26;
  if (!isLetter(i)) return null;
  const one = label[i].toUpperCase();
  if (isLetter(i + 1)) {
    const two = one + label[i + 1].toLowerCase();
    if (isLabelElement(two)) return two;
  }
  return isLabelElement(one) ? one : null;
}

/** The column of each atom site's element and how to read it:
 * _atom_site_type_symbol, else the element at the start of _atom_site_label
 * (many COD files have only the label). Column -1 when there is neither. */
function speciesColumn(atomHeaders: string[]): {
  column: number;
  read: (raw: string | undefined) => string;
} {
  const symbol = atomHeaders.findIndex((x) => x.includes("type_symbol"));
  if (symbol >= 0) return { column: symbol, read: cleanSpeciesSymbol };
  const label = atomHeaders.findIndex((x) => x === "_atom_site_label");
  return {
    column: label,
    read: (raw) => {
      const element = elementOfLabel(raw ?? "");
      if (!element) {
        throw new Error(`fromCIF: no element in the atom site label "${raw}" (and no _atom_site_type_symbol)`);
      }
      return element;
    },
  };
}

/**
 * Parses a CIF (Crystallographic Information File) string.
 *
 * Returns an ordered Structure unless `_atom_site_occupancy` marks a
 * partially occupied or shared site, in which case it returns a
 * DisorderedStructure (narrow with `isDisordered`). Occupancy is checked on
 * the asymmetric unit, before symmetry expansion, so fully occupied files
 * take the ordered path at negligible cost.
 *
 * A molecule (no cell, Cartesian `_atom_site_Cartn_x/y/z` positions only) is
 * put in a box around its atoms, as fromXYZ and fromPDB do without a cell;
 * the structure's `moleculeBox` then says so.
 * @api
 */
export function fromCIF(text: string): Structure | DisorderedStructure {
  let a = 0;
  let b = 0;
  let c = 0;

  let alpha = 0;
  let beta = 0;
  let gamma = 0;

  let atomHeaders: string[] = [];
  const atomRows: string[][] = [];

  let inLoop = false;
  let currentHeaders: string[] = [];
  let collectingAtoms = false;
  let collectingSymOps = false;
  // Headers mention atom sites but the loop kind is only known once data
  // starts (coordinate loop vs. aniso/geom/etc.). Resolved per loop.
  let potentialAtoms = false;
  let loopIsAniso = false;
  const symOpStrings: string[] = [];

  function resetLoopState() {
    inLoop = false;
    collectingAtoms = false;
    collectingSymOps = false;
    potentialAtoms = false;
    loopIsAniso = false;
    currentHeaders = [];
  }

  const r = new LineReader(text);
  let rawLine: string | null;
  while ((rawLine = r.next()) !== null) {
    const line = rawLine.trim();
    if (!line) continue;

    // Comments and data/save blocks always terminate an active loop.
    if (line.startsWith("#")) continue;
    if (line.startsWith("data_") || line.startsWith("save_")) {
      resetLoopState();
      continue;
    }

    if (line === "loop_") {
      inLoop = true;
      currentHeaders = [];
      collectingAtoms = false;
      collectingSymOps = false;
      potentialAtoms = false;
      loopIsAniso = false;
      continue;
    }

    if (line.startsWith("_cell_length_a")) {
      a = cleanValue(tokenize(line)[1]);
    } else if (line.startsWith("_cell_length_b")) {
      b = cleanValue(tokenize(line)[1]);
    } else if (line.startsWith("_cell_length_c")) {
      c = cleanValue(tokenize(line)[1]);
    } else if (line.startsWith("_cell_angle_alpha")) {
      alpha = cleanValue(tokenize(line)[1]);
    } else if (line.startsWith("_cell_angle_beta")) {
      beta = cleanValue(tokenize(line)[1]);
    } else if (line.startsWith("_cell_angle_gamma")) {
      gamma = cleanValue(tokenize(line)[1]);
    }

    if (inLoop && line.startsWith("_")) {
      // A tag after data rows have started belongs outside the loop:
      // terminate the loop and treat it as a regular tag line.
      if (atomRows.length > 0 && collectingAtoms) {
        resetLoopState();
        continue;
      }
      if (symOpStrings.length > 0 && collectingSymOps) {
        resetLoopState();
        continue;
      }

      currentHeaders.push(line);

      if (isSymOpHeader(line)) {
        collectingSymOps = true;
        collectingAtoms = false;
        potentialAtoms = false;
      } else if (line.includes("_atom_site_aniso_")) {
        // Anisotropic displacement parameters for the same sites —
        // never coordinate data.
        loopIsAniso = true;
        collectingAtoms = false;
        potentialAtoms = false;
      } else if (line.includes("_atom_site_")) {
        // Could be the coordinate loop, but also matches geom loops
        // (e.g. `_geom_angle_atom_site_label_1`). Decided at data time.
        if (!loopIsAniso) potentialAtoms = true;
        collectingSymOps = false;
      }

      continue;
    }

    if (inLoop && potentialAtoms && !collectingAtoms) {
      // First data row of a candidate atom loop: only coordinate loops
      // (with fractional or Cartesian columns) are collected; aniso/geom/etc.
      // ignored.
      const hasCoordinates = currentHeaders.some((h) =>
        /(fract|Cartn)_[xyz]/.test(h),
      );

      if (!hasCoordinates || loopIsAniso) {
        potentialAtoms = false;
      } else {
        potentialAtoms = false;
        collectingAtoms = true;
        collectingSymOps = false;
      }
    }

    if (inLoop && collectingAtoms) {
      if (atomHeaders.length === 0) {
        atomHeaders = [...currentHeaders];
      }

      atomRows.push(tokenize(line));
    }

    if (inLoop && collectingSymOps) {
      // Symop rows look like `12 'x+1/2, y, -z'` or `x, y, z`.
      // Parse the whole line instead of individual tokens so unquoted
      // operations are not split apart.
      let s = line;
      const idMatch = s.match(/^\d+\s+(.*)$/);
      if (idMatch) s = idMatch[1].trim();
      s = s.replace(/^['"]+|['"]+$/g, "").trim();

      if (s.includes(",")) {
        symOpStrings.push(s);
      }
    }
  }

  const column = (name: string) => atomHeaders.findIndex((x) => x.includes(name));

  if (column("fract_x") < 0 && column("Cartn_x") >= 0) {
    return moleculeFromCartesian(
      atomRows,
      column,
      speciesColumn(atomHeaders),
      a > 0 || b > 0 || c > 0,
    );
  }

  const lattice = fromParameters(a, b, c, alpha, beta, gamma);

  const ix = atomHeaders.findIndex((x) => x.includes("fract_x"));

  const iy = atomHeaders.findIndex((x) => x.includes("fract_y"));

  const iz = atomHeaders.findIndex((x) => x.includes("fract_z"));

  const { column: ispecies, read: readSpecies } = speciesColumn(atomHeaders);

  if (ix < 0 || iy < 0 || iz < 0 || ispecies < 0) {
    throw new Error("Missing required atom site columns");
  }

  const maxCol = Math.max(ix, iy, iz, ispecies);

  const asymSites = atomRows.map((row) => {
    if (row.length <= maxCol) {
      throw new Error("Incomplete atom site data row");
    }

    return {
      species: {
        symbol: readSpecies(row[ispecies]),
      },

      frac: new Float64Array([
        cleanValue(row[ix]),
        cleanValue(row[iy]),
        cleanValue(row[iz]),
      ]),
    };
  });

  // Occupancy check on the asymmetric unit, before symmetry expansion.
  // Hot loop for large P1 files: a string compare for the usual "1", full
  // parsing only otherwise, and stop at the first partial occupancy.
  const iocc = atomHeaders.findIndex((x) => x.includes("_occupancy"));
  if (iocc >= 0) {
    for (const row of atomRows) {
      const raw = row[iocc];
      if (raw === "1" || !isPartialOccupancy(raw)) continue;
      return disorderedFromAsymmetricUnit(
        lattice,
        asymSites,
        atomRows.map((r) => occupancyValue(r[iocc])),
        symOpStrings.length > 0 ? symOpStrings : ["x,y,z"],
      );
    }
  }

  if (symOpStrings.length === 0) {
    return { lattice, sites: asymSites };
  }

  const symOps = parseOperations(symOpStrings);

  const seen = new Set<string>();
  const sites: { species: { symbol: string }; frac: Float64Array }[] = [];

  for (const site of asymSites) {
    for (const op of symOps) {
      const operated = applyOperation(op, Array.from(site.frac));

      const frac = [
        wrapFrac(operated[0], EPS),
        wrapFrac(operated[1], EPS),
        wrapFrac(operated[2], EPS),
      ];

      const key = posKey(site.species.symbol, frac);

      if (!seen.has(key)) {
        seen.add(key);

        sites.push({
          species: { symbol: site.species.symbol },
          frac: new Float64Array(frac),
        });
      }
    }
  }

  return {
    lattice,
    sites,
  };
}

/**
 * A molecule from the rows of an atom loop with Cartesian positions only, in
 * a box around its atoms (moleculeBox). With a cell, Cartesian positions
 * would need the file's orthogonalisation convention: not read.
 */
function moleculeFromCartesian(
  atomRows: string[][],
  column: (name: string) => number,
  species: ReturnType<typeof speciesColumn>,
  hasCell: boolean,
): Structure {
  if (hasCell) {
    throw new Error(
      "fromCIF: Cartesian atom sites (_atom_site_Cartn_*) are only read without a cell",
    );
  }
  const ix = column("Cartn_x");
  const iy = column("Cartn_y");
  const iz = column("Cartn_z");
  const { column: ispecies, read: readSpecies } = species;
  if (iy < 0 || iz < 0 || ispecies < 0) {
    throw new Error("Missing required atom site columns");
  }
  if (atomRows.length === 0) throw new Error("fromCIF: molecule without atoms");

  const maxCol = Math.max(ix, iy, iz, ispecies);
  const atoms = atomRows.map((row) => {
    if (row.length <= maxCol) {
      throw new Error("Incomplete atom site data row");
    }
    return {
      symbol: readSpecies(row[ispecies]),
      position: [cleanValue(row[ix]), cleanValue(row[iy]), cleanValue(row[iz])],
    };
  });

  const { lattice, box } = moleculeBox(atoms.map((atom) => atom.position));
  const sites = atoms.map(({ symbol, position }) => ({
    species: { symbol },
    frac: fractional(
      lattice,
      new Float64Array(position.map((x, k) => x - box.origin[k])),
    ),
  }));

  return { lattice, sites, moleculeBox: box };
}

/**
 * Build a DisorderedStructure from a CIF asymmetric unit with partial
 * occupancies: rows sharing a position (e.g. Fe1 0.5 / Ni1 0.5) merge into
 * one disordered site, then each site is expanded by the symmetry
 * operations, deduplicated on position alone.
 */
function disorderedFromAsymmetricUnit(
  lattice: Structure["lattice"],
  asymSites: { species: { symbol: string }; frac: Float64Array }[],
  occu: number[],
  symOpStrings: string[],
): DisorderedStructure {
  // Step 1: group asymmetric-unit rows by position. The same element twice
  // at one position (e.g. Fe2+ / Fe3+, both cleaned to Fe) sums.
  const groups = new Map<
    string,
    { frac: Float64Array; fractions: Map<string, number> }
  >();
  asymSites.forEach((site, i) => {
    const key = posKey("", Array.from(site.frac));
    let g = groups.get(key);
    if (!g) {
      g = { frac: site.frac, fractions: new Map() };
      groups.set(key, g);
    }
    const sym = site.species.symbol;
    g.fractions.set(sym, (g.fractions.get(sym) ?? 0) + occu[i]);
  });

  const asym: DisorderedSite[] = [...groups.values()].map(
    ({ frac, fractions }) => {
      const total = [...fractions.values()].reduce((a, v) => a + v, 0);
      if (total > 1 + OVERFILL_TOL) {
        throw new Error(
          `fromCIF: occupancies at [${Array.from(frac).join(", ")}] sum to ${+total.toFixed(4)} (overfilled site)`,
        );
      }
      // Renormalize CIF rounding just above 1 (e.g. 3 x 0.334).
      const scale = total > 1 ? 1 / total : 1;
      return createDisorderedSite(
        frac,
        [...fractions].map(([symbol, fraction]) => ({
          symbol,
          fraction: fraction * scale,
        })),
      );
    },
  );

  // Step 2: expand each disordered site by symmetry, keyed on position only.
  const symOps = parseOperations(symOpStrings);
  const seen = new Set<string>();
  const sites: DisorderedSite[] = [];
  for (const site of asym) {
    for (const op of symOps) {
      const operated = applyOperation(op, Array.from(site.frac));
      const frac = [
        wrapFrac(operated[0], EPS),
        wrapFrac(operated[1], EPS),
        wrapFrac(operated[2], EPS),
      ];
      const key = posKey("", frac);
      if (!seen.has(key)) {
        seen.add(key);
        sites.push({
          frac: new Float64Array(frac),
          occupancy: site.occupancy.map((o) => ({ ...o })),
        });
      }
    }
  }

  return { disordered: true, lattice, sites };
}

/**
 * Serializes a Structure to a CIF string: the cell and fractional positions
 * (matsci-parse is predominantly for crystals). A molecule read without a
 * cell is written in its box (moleculeBox), its positions shifted by
 * -moleculeBox.origin.
 * @api
 */
export function toCIF(structure: Structure, precision = 6): string {
  assertOrdered(structure, "toCIF");
  const p = parameters(structure.lattice);

  const lines: string[] = [];

  lines.push("data_matsci-parse");
  lines.push("");

  lines.push("_symmetry_space_group_name_H-M 'P 1'");
  lines.push("_symmetry_Int_Tables_number 1");

  lines.push("");

  lines.push(`_cell_length_a ${p[0].toFixed(precision)}`);

  lines.push(`_cell_length_b ${p[1].toFixed(precision)}`);

  lines.push(`_cell_length_c ${p[2].toFixed(precision)}`);

  lines.push(`_cell_angle_alpha ${p[3].toFixed(precision)}`);

  lines.push(`_cell_angle_beta ${p[4].toFixed(precision)}`);

  lines.push(`_cell_angle_gamma ${p[5].toFixed(precision)}`);

  lines.push("");

  lines.push("loop_");
  lines.push("_atom_site_label");
  lines.push("_atom_site_type_symbol");
  lines.push("_atom_site_fract_x");
  lines.push("_atom_site_fract_y");
  lines.push("_atom_site_fract_z");

  for (let i = 0; i < structure.sites.length; i++) {
    const site = structure.sites[i];

    lines.push(
      `${site.species.symbol}${i + 1} ` +
        `${site.species.symbol} ` +
        `${site.frac[0].toFixed(precision)} ` +
        `${site.frac[1].toFixed(precision)} ` +
        `${site.frac[2].toFixed(precision)}`,
    );
  }

  return lines.join("\n");
}
