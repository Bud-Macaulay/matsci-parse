import { createLattice } from "../lattice/lattice";
import { inverse } from "../lattice/inverse";
import { Structure } from "../structure/structure";
import { Site } from "../site/site";
import { VolumetricData, createVolumetricData } from "../volumetric/volumetric";
import { AtomicNumberToSymbol } from "../data/periodictable/atomicData";
import { LengthUnitSystem } from "../units/length";

const BOHR_TO_ANG = LengthUnitSystem.convert(1, "bohr", "angstrom");

/** Yes, no, or decide from the file (see {@link fromCube}). */
export type CubePeriodicity = boolean | "infer";

/** Options for parsing Gaussian cube files. */
export interface CubeOptions {
  /**
   * The grid wraps at the box faces: point N along an axis would be point 0 again (cubes of a
   * periodic cell, from CP2K, Quantum ESPRESSO pp.x, …). Otherwise the grid ends at its last
   * points (Gaussian, ORCA, … molecules). Default "infer".
   */
  periodicGrid?: CubePeriodicity;
  /**
   * The structure is a crystal with the box as its lattice. Otherwise a molecule put in the box,
   * with `moleculeBox` set. Default "infer".
   */
  periodicSites?: CubePeriodicity;
}

/** How a periodicity was decided: given, from the atoms, from the data, or by default. */
export type CubePeriodicitySource =
  "option" | "atoms" | "data" | "grid" | "default";

/** What a cube file holds. */
export interface CubeFile {
  structure: Structure;
  /**
   * The grid. Its `basis` is the box N_i × voxel_i (Å, rows), so grid point (i, j, k) sits at
   * origin + (i/N1, j/N2, k/N3)·basis, as for CHGCAR. One channel per value per point: several
   * orbitals (see `orbitals`) or the file's NVal values.
   */
  volumetric: VolumetricData;
  /** The two comment lines. */
  comments: [string, string];
  /** The orbital numbers of the channels, when the file lists them (negative atom count). */
  orbitals?: number[];
  /** Whether the grid wraps, and how that was decided. */
  periodicGrid: { value: boolean; from: CubePeriodicitySource };
  /** Whether the structure is a crystal, and how that was decided. */
  periodicSites: { value: boolean; from: CubePeriodicitySource };
}

/**
 * Parses a Gaussian cube file: its atoms and its volumetric grid (a density, an orbital, an
 * ESP, …), converting Bohr to Å (a negative voxel count means the file is already in Å).
 *
 * The format has no cell and no periodic flag, so by default both are inferred:
 * - atoms outside the box or within 0.5 Å of a face: a crystal (molecular cubes leave a margin),
 *   and its grid wraps;
 * - otherwise from the data, on faces where it is not negligible (> 1e-3 of the largest |value|):
 *   a much larger jump (> 10×) from the last plane to the first than between neighbouring planes on
 *   any face means the grid does not wrap, a similar one (≤ 3×) on the faces that change means
 *   it does; the sites then follow the grid;
 * - otherwise (nothing at the faces) a molecule, whose grid does not wrap: the surfaces look the
 *   same either way, and no periodic copies of its atoms are drawn.
 * @api
 */
export function fromCube(text: string, options: CubeOptions = {}): CubeFile {
  const lines = text.split(/\r?\n/);
  if (lines.length < 6) throw new Error("Cube file is too short");
  const comments: [string, string] = [lines[0].trim(), lines[1].trim()];
  const nums = (i: number) => {
    const line = lines[i];
    if (line === undefined) throw new Error("Cube file is too short");
    return line.trim().split(/\s+/).map(Number);
  };

  const head = nums(2);
  const natomsSigned = head[0];
  if (!Number.isInteger(natomsSigned) || head.length < 4)
    throw new Error("Invalid cube atom count / origin line");
  const withOrbitals = natomsSigned < 0;
  const natoms = Math.abs(natomsSigned);
  const nval = !withOrbitals && head.length >= 5 ? head[4] : 1;

  const n: number[] = [];
  const voxel: number[][] = [];
  for (let a = 0; a < 3; a++) {
    const v = nums(3 + a);
    if (v.length < 4 || !Number.isInteger(v[0]) || v[0] === 0)
      throw new Error(`Invalid cube voxel line ${a + 1}`);
    n.push(Math.abs(v[0]));
    voxel.push(v.slice(1, 4));
  }
  // The sign of the first count sets the units of everything (origin, voxels, atoms).
  const scale = nums(3)[0] > 0 ? BOHR_TO_ANG : 1;
  const origin = head.slice(1, 4).map((x) => x * scale) as [
    number,
    number,
    number,
  ];
  const basis = voxel.flatMap((v, a) => v.map((x) => x * scale * n[a]));
  const lattice = createLattice(basis);
  const inv = inverse(lattice).data;

  // Atoms: Cartesian (Å, as in the file) for now; fractional once the frame is decided.
  const atoms: { z: number; charge: number; pos: number[] }[] = [];
  for (let i = 0; i < natoms; i++) {
    const t = nums(6 + i);
    if (t.length < 5) throw new Error(`Invalid cube atom line ${i + 1}`);
    atoms.push({
      z: Math.round(t[0]),
      charge: t[1],
      pos: [t[2], t[3], t[4]].map((p) => p * scale),
    });
  }

  // Everything after the atoms is numbers: [orbital count, orbital ids…] then the grid.
  const [n1, n2, n3] = n;
  let channels = nval;
  let orbitals: number[] | undefined;
  const values = new Float64Array(n1 * n2 * n3 * Math.max(1, nval));
  let have = 0;
  let header: number[] | null = withOrbitals ? [] : null;
  let total = values.length;
  let file: Float64Array = values;
  for (let li = 6 + natoms; li < lines.length && have < total; li++) {
    const line = lines[li].trim();
    if (!line) continue;
    for (const tok of line.split(/\s+/)) {
      const x = Number(tok);
      if (header) {
        header.push(x);
        if (header.length === header[0] + 1) {
          orbitals = header.slice(1);
          channels = orbitals.length;
          header = null;
          total = n1 * n2 * n3 * channels;
          if (total !== values.length) file = new Float64Array(total);
        }
        continue;
      }
      if (have < total) file[have++] = x;
    }
  }
  if (have < total)
    throw new Error(`Cube grid is short: ${have} of ${total} values`);

  // File order: i (axis 1) slowest, k (axis 3) fastest, channel innermost. VolumetricData: shape
  // [N3, N2, N1] with i fastest along the first basis vector.
  const data = new Float64Array(total);
  const c = channels;
  for (let i = 0; i < n1; i++)
    for (let j = 0; j < n2; j++)
      for (let k = 0; k < n3; k++) {
        const src = ((i * n2 + j) * n3 + k) * c;
        const dst = ((k * n2 + j) * n1 + i) * c;
        for (let q = 0; q < c; q++) data[dst + q] = file[src + q];
      }

  const grid = decide(options.periodicGrid, () =>
    atomsAtFaces(atoms, origin, inv)
      ? { value: true, from: "atoms" }
      : (wrapsByData(data, [n3, n2, n1], c) ?? {
          value: false,
          from: "default",
        }),
  );
  const sitesPeriodic = decide(options.periodicSites, () =>
    atomsAtFaces(atoms, origin, inv)
      ? { value: true, from: "atoms" }
      : { value: grid.value, from: "grid" },
  );

  const volumetric = createVolumetricData({
    shape: [n3, n2, n1],
    channels: c,
    data,
    basis: lattice.basis,
    origin,
    field: comments[1] || comments[0] || undefined,
    metadata: {
      format: "cube",
      periodic: grid.value,
      ...(orbitals && { orbitals }),
    },
  });

  // Molecules: the structure's positions are the file's minus the box origin (moleculeBox).
  const shift = sitesPeriodic.value ? [0, 0, 0] : origin;
  const sites: Site[] = atoms.map(({ z, charge, pos }) => {
    const [x, y, w] = pos.map((p, k) => p - shift[k]);
    return {
      species: { symbol: AtomicNumberToSymbol.get(z) ?? "X" },
      frac: new Float64Array([
        inv[0] * x + inv[3] * y + inv[6] * w,
        inv[1] * x + inv[4] * y + inv[7] * w,
        inv[2] * x + inv[5] * y + inv[8] * w,
      ]),
      ...(charge !== z && { properties: { charge } }),
    };
  });
  const structure: Structure = {
    lattice,
    sites,
    ...(!sitesPeriodic.value && { moleculeBox: { padding: 0, origin } }),
  };
  return {
    structure,
    volumetric,
    comments,
    ...(orbitals && { orbitals }),
    periodicGrid: grid,
    periodicSites: sitesPeriodic,
  };
}

type Decision = { value: boolean; from: CubePeriodicitySource };

function decide(
  option: CubePeriodicity | undefined,
  infer: () => Decision,
): Decision {
  return option === undefined || option === "infer"
    ? infer()
    : { value: option, from: "option" };
}

/** Is any atom outside the box, or within `margin` Å of one of its faces? */
function atomsAtFaces(
  atoms: { pos: number[] }[],
  origin: number[],
  inv: ArrayLike<number>,
  margin = 0.5,
): boolean {
  // Distance between the faces normal to axis a: |b_a| times the cosine to the face normal,
  // i.e. 1 / |reciprocal row a| (the inverse's column a).
  const gap = [0, 1, 2].map(
    (a) => 1 / Math.hypot(inv[a], inv[3 + a], inv[6 + a]),
  );
  return atoms.some(({ pos }) => {
    const [x, y, w] = pos.map((p, k) => p - origin[k]);
    return [0, 1, 2].some((a) => {
      const f = inv[a] * x + inv[3 + a] * y + inv[6 + a] * w;
      return f * gap[a] < margin || (1 - f) * gap[a] < margin;
    });
  });
}

/**
 * Does the data continue across the box faces? Per axis, on faces where it is not negligible,
 * compares the mean jump from the last plane to the first with that between the first two
 * planes. Undefined when no face says (all negligible, or in between).
 */
function wrapsByData(
  data: Float64Array,
  [D, H, W]: [number, number, number],
  c: number,
): Decision | undefined {
  let max = 0;
  for (let i = 0; i < data.length; i += c) {
    const a = Math.abs(data[i]);
    if (a > max) max = a;
  }
  if (!(max > 0)) return undefined;
  const at = (x: number, y: number, z: number) =>
    data[((z * H + y) * W + x) * c];
  const N = [W, H, D];
  let wraps = 0,
    ends = 0;
  for (let a = 0; a < 3; a++) {
    if (N[a] < 3) continue;
    const [U, V] = a === 0 ? [H, D] : a === 1 ? [W, D] : [W, H];
    const get = (i: number, u: number, v: number) =>
      a === 0 ? at(i, u, v) : a === 1 ? at(u, i, v) : at(u, v, i);
    const su = Math.max(1, Math.floor(U / 64)),
      sv = Math.max(1, Math.floor(V / 64));
    let face = 0,
      wrap = 0,
      inner = 0,
      cnt = 0;
    for (let u = 0; u < U; u += su)
      for (let v = 0; v < V; v += sv) {
        const first = get(0, u, v);
        face += Math.abs(first) + Math.abs(get(N[a] - 1, u, v));
        wrap += Math.abs(get(N[a] - 1, u, v) - first);
        inner += Math.abs(get(1, u, v) - first);
        cnt++;
      }
    if (face / (2 * cnt) < 1e-3 * max) continue;
    // Flat along this axis (no change across the face or inside): says nothing.
    if (wrap + inner <= 1e-9 * max * cnt) continue;
    if (wrap <= 3 * inner) wraps++;
    else if (wrap > 10 * inner) ends++;
  }
  // A sampled periodic function cannot jump at a face: one face that does decides it.
  if (ends) return { value: false, from: "data" };
  return wraps ? { value: true, from: "data" } : undefined;
}
