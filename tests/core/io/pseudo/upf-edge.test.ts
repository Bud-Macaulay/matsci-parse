import { describe, it, expect } from "vitest";

import { fromUPF, toUPF } from "@/core/io/pseudo/upf";
import { validate } from "@/core/pseudopotential/validate";

import { heNcUpf, hUsppUpf, oPawUpf } from "./teststrings/upf";

/** Minimal valid UPF skeleton (mesh of 3) for section-absence tests. */
const skeleton = (body: string): string =>
  [
    '<UPF version="2.0.1">',
    '<PP_HEADER element="X" pseudo_type="NC" relativistic="scalar" is_ultrasoft=".false." is_paw=".false." is_coulomb=".false." has_so=".false." has_wfc=".false." has_gipaw=".false." paw_as_gipaw=".false." core_correction=".false." functional="PBE" z_valence="1" total_psenergy="0" wfc_cutoff="0" rho_cutoff="0" l_max="0" l_max_rho="0" l_local="-1" mesh_size="3" number_of_wfc="0" number_of_proj="1"/>',
    body,
    "</UPF>",
  ].join("\n");

const mesh3 = [
  "<PP_MESH>",
  "<PP_R>",
  "0.01 0.02 0.03",
  "</PP_R>",
  "<PP_RAB>",
  "0.01 0.01 0.01",
  "</PP_RAB>",
  "</PP_MESH>",
].join("\n");

const local3 = ["<PP_LOCAL>", "-1.0 -0.9 -0.8", "</PP_LOCAL>"].join("\n");

const nonlocal1 = [
  "<PP_NONLOCAL>",
  '<PP_BETA index="1" angular_momentum="0" label="1S" ultrasoft_cutoff_radius="1.0">',
  "0.1 0.2 0.3",
  "</PP_BETA>",
  "<PP_DIJ>",
  "1 1 0.5",
  "</PP_DIJ>",
  "</PP_NONLOCAL>",
].join("\n");

const rho3 = ["<PP_RHOATOM>", "0.1 0.1 0.1", "</PP_RHOATOM>"].join("\n");

describe("UPF missing-section errors", () => {
  it("throws on missing PP_MESH", () => {
    expect(() =>
      fromUPF(skeleton([local3, nonlocal1, rho3].join("\n"))),
    ).toThrow("Missing PP_MESH");
  });

  it("throws on missing PP_LOCAL", () => {
    expect(() =>
      fromUPF(skeleton([mesh3, nonlocal1, rho3].join("\n"))),
    ).toThrow("Missing PP_LOCAL");
  });

  it("throws on missing PP_NONLOCAL", () => {
    expect(() =>
      fromUPF(skeleton([mesh3, local3, rho3].join("\n"))),
    ).toThrow("Missing PP_NONLOCAL");
  });

  it("throws on missing PP_RHOATOM", () => {
    expect(() =>
      fromUPF(skeleton([mesh3, local3, nonlocal1].join("\n"))),
    ).toThrow("Missing PP_RHOATOM");
  });
});

describe("UPF PP_DIJ lenient fallback", () => {
  it("keeps out-of-range triplets instead of misreading a matrix", () => {
    const text = skeleton(
      [
        mesh3,
        local3,
        nonlocal1.replace("1 1 0.5", "5 5 0.5"),
        rho3,
      ].join("\n"),
    );
    const pp = fromUPF(text);
    expect(pp.nonlocal.dij).toEqual([[5, 5, 0.5]]);
  });
});

/** Minimal PAW UPF with wavefunctions nested inside PP_PAW (non-standard). */
const nestedPawUpf = [
  '<UPF version="2.0.1">',
  '<PP_HEADER element="X" pseudo_type="PAW" relativistic="scalar" is_ultrasoft=".true." is_paw=".true." is_coulomb=".false." has_so=".false." has_wfc=".true." has_gipaw=".false." paw_as_gipaw=".false." core_correction=".false." functional="PBE" z_valence="1" total_psenergy="0" wfc_cutoff="0" rho_cutoff="0" l_max="0" l_max_rho="0" l_local="-1" mesh_size="3" number_of_wfc="1" number_of_proj="1"/>',
  mesh3,
  local3,
  nonlocal1,
  "<PP_PSWFC></PP_PSWFC>",
  rho3,
  '<PP_PAW paw_data_format="3" core_energy="-1.0">',
  "<PP_OCCUPATIONS>",
  "0.5 0.5",
  "</PP_OCCUPATIONS>",
  "<PP_AE_NLCC>",
  "0.01 0.01 0.01",
  "</PP_AE_NLCC>",
  "<PP_AE_VLOC>",
  "-2.0 -1.9 -1.8",
  "</PP_AE_VLOC>",
  '<PP_AEWFC.1 l="0" label="1S">',
  "0.01 0.02 0.03",
  "</PP_AEWFC.1>",
  '<PP_PSWFC.1 l="0" label="1S">',
  "0.02 0.03 0.04",
  "</PP_PSWFC.1>",
  "</PP_PAW>",
  "</UPF>",
].join("\n");

describe("UPF nested PAW wavefunctions", () => {
  it("merges inner PP_AEWFC/PP_PSWFC into the top-level lists", () => {
    const pp = fromUPF(nestedPawUpf);
    expect(pp.fullWfc!.length).toBe(1);
    expect(Array.from(pp.fullWfc![0].aewfc)).toEqual([0.01, 0.02, 0.03]);
    // Empty top-level PP_PSWFC is back-filled from the inner data.
    expect(pp.pswfc.length).toBe(1);
    expect(Array.from(pp.pswfc[0].chi)).toEqual([0.02, 0.03, 0.04]);
    expect(pp.paw!.aeWfcs.length).toBe(1);
    expect(pp.paw!.psWfcs.length).toBe(1);
  });

  it("round-trips through the spec-layout top-level sections", () => {
    const a = fromUPF(nestedPawUpf);
    expect(fromUPF(toUPF(a))).toEqual(a);
  });
});

describe("UPF partial waves in PP_FULL_WFC", () => {
  const wave = (tag: string, x: number) =>
    `<${tag} l="0" label="1S">\n${x} ${x} ${x}\n</${tag}>`;
  const text = nestedPawUpf
    .replace(/<PP_AEWFC\.1[\s\S]*<\/PP_PSWFC\.1>\n/, "")
    .replace("<PP_PSWFC></PP_PSWFC>", `<PP_PSWFC>\n${wave("PP_CHI.1", 9).replace('l="0"', 'l="0" occupation="1"')}\n</PP_PSWFC>`);
  const withWaves = (...waves: string[]) =>
    fromUPF(text.replace("<PP_RHOATOM>", `<PP_FULL_WFC>\n${waves.join("\n")}\n</PP_FULL_WFC>\n<PP_RHOATOM>`));
  const values = (waves: { aewfc: Float64Array }[] = []) => waves.map((w) => w.aewfc[0]);

  it("reads the all-electron waves, their small components and the pseudo waves apart", () => {
    const pp = withWaves(
      wave("PP_AEWFC.1", 1), wave("PP_AEWFC.2", 2),
      wave("PP_AEWFC_REL.1", 3), wave("PP_AEWFC_REL.2", 4),
      wave("PP_PSWFC.1", 5), wave("PP_PSWFC.2", 6),
    );
    expect(values(pp.fullWfc)).toEqual([1, 2]);
    expect(values(pp.paw!.aeWfcs)).toEqual([1, 2]);
    expect(values(pp.paw!.aeWfcsRel)).toEqual([3, 4]);
    expect(values(pp.paw!.psWfcs)).toEqual([5, 6]);
    expect(pp.pswfc.map((w) => w.chi[0])).toEqual([9]);
    expect(fromUPF(toUPF(pp))).toEqual(pp);
  });

  it("does not take the atomic orbitals for missing pseudo waves", () => {
    const pp = withWaves(wave("PP_AEWFC.1", 1));
    expect(pp.paw!.psWfcs).toEqual([]);
    expect(pp.paw!.aeWfcsRel).toBeUndefined();
    expect(pp.pswfc.length).toBe(1);
  });
});

describe("UPF augmentation charges without L", () => {
  it("reads PP_QIJ.i.j and the polynomials of its pairs, and writes them back", () => {
    const augmentation = [
      '<PP_AUGMENTATION q_with_l="F" nqf="2" nqlc="1">',
      "<PP_Q>\n0.5 0.6 0.6 0.7\n</PP_Q>",
      // for i, j = 11, 21, 12, 22
      "<PP_QFCOEF>\n1.1 1.2 2.1 2.2 2.1 2.2 3.1 3.2\n</PP_QFCOEF>",
      "<PP_RINNER>\n1.5\n</PP_RINNER>",
      "<PP_QIJ.1.1>\n1 2 3\n</PP_QIJ.1.1>",
      "<PP_QIJ.1.2>\n4 5 6\n</PP_QIJ.1.2>",
      "<PP_QIJ.2.2>\n7 8 9\n</PP_QIJ.2.2>",
      "</PP_AUGMENTATION>",
      "</PP_NONLOCAL>",
    ].join("\n");
    const pp = fromUPF(
      skeleton([mesh3, local3, nonlocal1.replace("</PP_NONLOCAL>", augmentation), rho3].join("\n")),
    );
    const aug = pp.nonlocal.augmentation!;
    expect(aug.qWithL).toBe(false);
    expect(aug.qijl!.map(({ i, j, l, qijl }) => [i, j, l, qijl[0]])).toEqual([
      [1, 1, undefined, 1],
      [1, 2, undefined, 4],
      [2, 2, undefined, 7],
    ]);
    expect(Array.from(aug.qfcoeff!)).toEqual([1.1, 1.2, 2.1, 2.2, 3.1, 3.2]);
    expect(toUPF(pp).match(/<PP_QFCOEF>([\s\S]*)<\/PP_QFCOEF>/)![1].trim().split(/\s+/)).toHaveLength(8);
    expect(fromUPF(toUPF(pp))).toEqual(pp);
  });
});

describe("UPF mesh and header canonicalization", () => {
  it("infers rmax from the mesh when the attribute is absent", () => {
    // mesh3 carries no PP_MESH attributes at all (atompaw style).
    const text = skeleton([mesh3, local3, nonlocal1, rho3].join("\n"));
    const pp = fromUPF(text);
    expect(pp.mesh.rmax).toBeCloseTo(0.03);
    expect(toUPF(pp)).toContain('rmax="');
  });

  it("recomputes mesh and count fields on serialize", () => {
    const pp = fromUPF(heNcUpf);
    const stale = {
      ...pp,
      header: {
        ...pp.header,
        meshSize: 1,
        numberOfWfc: 99,
        numberOfProj: 99,
      },
    };
    const out = toUPF(stale);
    expect(out).toContain(`mesh_size="${pp.mesh.r.length}"`);
    expect(out).toContain(`number_of_wfc="${pp.pswfc.length}"`);
    expect(out).toContain(`number_of_proj="${pp.nonlocal.betas.length}"`);
  });
});

describe("UPF full augmentation attributes", () => {
  it("round-trips every augmentation field", () => {
    const base = fromUPF(hUsppUpf);
    const n = base.mesh.r.length;
    const pp = {
      ...base,
      nonlocal: {
        ...base.nonlocal,
        augmentation: {
          ...base.nonlocal.augmentation,
          rMatchAugfun: 1.5,
          cutoffR: 2.5,
          cutoffRIndex: 100,
          irc: 99,
          lmaxAug: 1,
          augmentationEpsilon: 1e-8,
          qfcoeff: new Float64Array(n).fill(0.1),
          rinner: new Float64Array(n).fill(0.2),
        },
      },
    };
    const c = fromUPF(toUPF(pp));
    expect(c.nonlocal.augmentation).toEqual(pp.nonlocal.augmentation);
    expect(validate(c)).toEqual([]);
  });
});

describe("UPF GIPAW VLOCAL", () => {
  it("round-trips AE/PS local potentials", () => {
    const base = fromUPF(oPawUpf);
    const n = base.mesh.r.length;
    const pp = {
      ...base,
      gipaw: {
        ...base.gipaw!,
        vlocAe: new Float64Array(n).fill(-3.0),
        vlocPs: new Float64Array(n).fill(-2.0),
      },
    };
    const c = fromUPF(toUPF(pp));
    expect(c.gipaw).toEqual(pp.gipaw);
  });
});
