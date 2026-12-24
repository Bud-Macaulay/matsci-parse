import { parseFortranNumber } from "../parseUtils/fortran-helpers";
import { PW_CARD } from "../kpoints/qe";
import type { HubbardCard, HubbardEntry, HubbardVEntry } from "./schema/cards";

const BASES = ["atomic", "ortho-atomic", "norm-atomic", "wf", "pseudo"] as const;

/** Keyword of each parameter that belongs to one manifold, in the order they are written. */
const PARAMETERS = {
  U: "u",
  J0: "j0",
  J: "j",
  B: "b",
  E2: "e2",
  E3: "e3",
  ALPHA: "alpha",
} as const;

const isParameter = (word: string): word is keyof typeof PARAMETERS => word in PARAMETERS;

/** Species label and manifold of `Fe1-3d`; null for other forms (several manifolds, single orbitals). */
function splitManifold(word: string): { label: string; manifold: string } | null {
  const m = /^(.+)-(\d[spdf])$/i.exec(word);
  // a label holding a manifold itself is a background form such as Mn-3p-3s
  return m && !/-\d[spdf]$/i.test(m[1]) ? { label: m[1], manifold: m[2].toLowerCase() } : null;
}

/** An energy in eV, or null if the word is not a number. */
function energy(word: string): number | null {
  return /^[+-]?(\d+\.?\d*|\.\d+)([ed][+-]?\d+)?$/i.test(word) ? parseFortranNumber(word) : null;
}

/**
 * Read the HUBBARD card of a Quantum ESPRESSO pw.x input (7.1 and later);
 * undefined if there is none. All parameters are in eV.
 *
 * Lines with parameters of single orbitals or of several manifolds together
 * are kept as they are in `raw`.
 */
export function fromPWHubbard(text: string): HubbardCard | undefined {
  const lines = text.split("\n").map((l) => l.replace(/[!#].*/, "").trim());
  const start = lines.findIndex((l) => /^HUBBARD\b/i.test(l));
  if (start < 0) return undefined;

  const option = lines[start].slice("HUBBARD".length).replace(/[{}()]/g, " ").trim().toLowerCase();
  const basis = BASES.find((b) => b === option);
  if (!basis) {
    throw new Error(`HUBBARD: unsupported projectors '${option}' (expected ${BASES.join(", ")})`);
  }

  const entries: HubbardEntry[] = [];
  const vEntries: HubbardVEntry[] = [];
  const raw: string[] = [];

  for (const line of lines.slice(start + 1)) {
    if (!line) continue;
    if (line.startsWith("&") || PW_CARD.test(line)) break;

    const [keyword, ...words] = line.split(/\s+/);
    const parameter = keyword.toUpperCase();
    const value = energy(words[words.length - 1] ?? "");
    if (value === null) throw new Error(`HUBBARD: cannot read the number in '${line}'`);

    if (parameter === "V") {
      const [first, second] = [splitManifold(words[0]), splitManifold(words[1] ?? "")];
      const [i, j] = [Number(words[2]), Number(words[3])];
      if (first && second && Number.isInteger(i) && Number.isInteger(j) && words.length === 5) {
        vEntries.push({
          labelI: first.label,
          manifoldI: first.manifold,
          labelJ: second.label,
          manifoldJ: second.manifold,
          i,
          j,
          v: value,
        });
      } else {
        raw.push(line);
      }
      continue;
    }

    if (!isParameter(parameter)) throw new Error(`HUBBARD: unknown parameter in '${line}'`);
    const orbital = splitManifold(words[0]);
    if (!orbital || words.length !== 2) {
      raw.push(line);
      continue;
    }
    let entry = entries.find((e) => e.label === orbital.label && e.manifold === orbital.manifold);
    if (!entry) entries.push((entry = orbital));
    entry[PARAMETERS[parameter]] = value;
  }

  return {
    basis,
    ...(entries.length > 0 && { entries }),
    ...(vEntries.length > 0 && { vEntries }),
    ...(raw.length > 0 && { raw }),
  };
}

/** Serialize a HUBBARD card for a Quantum ESPRESSO pw.x input. */
export function toPWHubbard(card: HubbardCard): string {
  const lines = [`HUBBARD (${card.basis})`];
  for (const entry of card.entries ?? []) {
    for (const [keyword, key] of Object.entries(PARAMETERS)) {
      const value = entry[key];
      if (value !== undefined) lines.push(`${keyword} ${entry.label}-${entry.manifold} ${value}`);
    }
  }
  for (const v of card.vEntries ?? []) {
    lines.push(`V ${v.labelI}-${v.manifoldI} ${v.labelJ}-${v.manifoldJ} ${v.i} ${v.j} ${v.v}`);
  }
  lines.push(...(card.raw ?? []));
  return lines.join("\n");
}
