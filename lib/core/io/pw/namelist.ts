/**
 * Quantum ESPRESSO Fortran namelist parser.
 *
 * Parses QE-style namelists (`&NAME ... /`) from input text.
 * Supports strings, reals (including Fortran D notation),
 * logicals, integers, array syntax `key(i) = value` and lists of numbers
 * `key(i) = v1, v2, …`; entries may share a line with or without commas.
 */

export interface QeNamelist {
  /** Namelist block name (uppercase). */
  name: string;
  /** Key → raw string value (keys stored lowercase). */
  values: Map<string, string>;
  /** Keys whose value was a quoted string. */
  strings: Set<string>;
}

function convertFortranReal(s: string): string {
  const v = s.replace(/[dD]/g, "e");
  return String(Number.parseFloat(v));
}

function convertValue(raw: string): string {
  const trimmed = raw.trim();

  // quoted string
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }

  // logical
  if (/^\.(?:true|false)\.$/i.test(trimmed)) {
    return trimmed.toLowerCase() === ".true." ? "true" : "false";
  }

  // Fortran D-notation real
  if (/[dD]/.test(trimmed)) {
    return convertFortranReal(trimmed);
  }

  return trimmed;
}

/**
 * `line` up to its comment or the namelist's closing "/", plus the same text
 * with quoted strings blanked out, so that commas, "=", "!" and "/" inside
 * them are not taken for syntax.
 */
function scanLine(line: string): { raw: string; masked: string; closed: boolean } {
  let masked = line.replace(/'[^']*'|"[^"]*"/g, (q) => "\x01".repeat(q.length));
  const comment = masked.indexOf("!");
  if (comment >= 0) masked = masked.slice(0, comment);
  // a "/" standing alone (paths belong in quotes, but "./dir" is left intact)
  const close = masked.search(/^\s*\/|[\s,]\/(?=\s|$)/);
  if (close >= 0) masked = masked.slice(0, masked.indexOf("/", close));
  return { raw: line.slice(0, masked.length), masked, closed: close >= 0 };
}

/** `key =` or `key(i) =`: entries may be separated by commas, blanks or newlines. */
const ENTRY = /([a-z_]\w*)[ \t]*(\([\d\s,]+\))?[ \t]*=/gi;

/** Fortran list items: separated by commas and/or blanks, `r*value` repeated, null where `,,`. */
function listItems(raw: string): (string | null)[] {
  const items: (string | null)[] = [];
  for (const part of raw.split(",")) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) items.push(null);
    for (const w of words) {
      const repeat = w.match(/^(\d+)\*(.*)$/);
      if (repeat) for (let k = 0; k < Number(repeat[1]); k++) items.push(repeat[2] || null);
      else items.push(w);
    }
  }
  return items;
}

const isNumeric = (s: string) => /^[+-]?(\d+\.?\d*|\.\d+)([ed][+-]?\d+)?$/i.test(s);

/** Store one entry; a list of numbers fills key(i), key(i+1), … as Fortran does. */
function storeEntry({ values, strings }: QeNamelist, key: string, index: string | undefined, rawValue: string): void {
  const raw = rawValue.trim().replace(/,$/, "").trim();
  const storeKey = index ? key + index.replace(/\s+/g, "") : key;
  const start = index ? Number(index.slice(1, -1)) : 1; // NaN for key(i,j)
  const items = /['"]/.test(raw) || Number.isNaN(start) ? [] : listItems(raw);
  if (items.length < 2 || !items.every((x) => x === null || isNumeric(x))) {
    values.set(storeKey, convertValue(raw));
    if (/^['"]/.test(raw)) strings.add(storeKey);
    else strings.delete(storeKey);
    return;
  }
  if (!index && items[0] !== null) values.set(key, convertValue(items[0]));
  items.forEach((x, k) => {
    if (x !== null) values.set(`${key}(${start + k})`, convertValue(x));
  });
}

/**
 * Parse a single QE namelist block from lines.
 * Returns the namelist and the index of the line with the closing `/`.
 */
function parseOne(
  lines: string[],
  start: number,
): { namelist: QeNamelist; end: number } | null {
  const openMatch = lines[start].match(/^\s*&(\w+)/);
  if (!openMatch) return null;

  const namelist: QeNamelist = {
    name: openMatch[1].toUpperCase(),
    values: new Map(),
    strings: new Set(),
  };

  let raw = "";
  let masked = "";
  let end = lines.length; // unterminated namelist
  for (let i = start; i < lines.length; i++) {
    // entries may start on the &NAME line
    const scanned = scanLine(i === start ? lines[i].slice(openMatch[0].length) : lines[i]);
    raw += scanned.raw + "\n";
    masked += scanned.masked + "\n";
    if (scanned.closed) {
      end = i;
      break;
    }
  }

  const entries = [...masked.matchAll(ENTRY)];
  entries.forEach((m, k) => {
    const value = raw.slice(m.index + m[0].length, entries[k + 1]?.index ?? raw.length);
    storeEntry(namelist, m[1].toLowerCase(), m[2], value);
  });
  return { namelist, end };
}

/**
 * Parse all QE namelists from input text.
 * Returns namelists in order of appearance.
 */
export function parseQeNamelist(text: string): QeNamelist[] {
  const lines = text.split("\n");
  const result: QeNamelist[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (/^\s*&\w+/.test(lines[i])) {
      const parsed = parseOne(lines, i);
      if (parsed) {
        result.push(parsed.namelist);
        i = parsed.end;
      }
    }
  }

  return result;
}

/** Find a namelist block by name. */
function findBlock(
  namelists: QeNamelist[],
  block: string,
): QeNamelist | undefined {
  const upper = block.toUpperCase();
  return namelists.find((n) => n.name === upper);
}

/** Get a raw string value from a namelist block. */
export function getString(
  namelists: QeNamelist[],
  block: string,
  key: string,
): string | undefined {
  return findBlock(namelists, block)?.values.get(key.toLowerCase());
}

/** Get a numeric value from a namelist block. */
export function getNumber(
  namelists: QeNamelist[],
  block: string,
  key: string,
): number | undefined {
  const raw = getString(namelists, block, key);
  if (raw === undefined) return undefined;
  const n = Number.parseFloat(raw);
  return Number.isNaN(n) ? undefined : n;
}

/** Get an array value (e.g. celldm(1)..celldm(6)) from a namelist block. */
export function getArray(
  namelists: QeNamelist[],
  block: string,
  key: string,
  size: number,
): number[] {
  const lower = key.toLowerCase();
  const result: number[] = [];
  for (let i = 1; i <= size; i++) {
    // `key = x` without an index sets the first element
    const raw =
      getString(namelists, block, `${lower}(${i})`) ??
      (i === 1 ? getString(namelists, block, lower) : undefined);
    if (raw !== undefined) {
      result.push(Number.parseFloat(raw));
    } else {
      result.push(0);
    }
  }
  return result;
}
