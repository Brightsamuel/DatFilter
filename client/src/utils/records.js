// The results pipeline as plain functions, with no Vue in them. The results
// store (stores/results.js) chains them with computed(), and the tests in
// client/test/records.test.js call them directly.
//
//   records from the server
//     → toRows            each row remembers where it was found
//     → mergeDuplicates   the same person found twice becomes one row
//     → splitByRequired   rows missing a ★ field are set aside
//     → searchRows        rows containing every word of the search
//     → sortRows          ordered by the column you chose

/**
 * The last column: where each person was found. It isn't a field. Field keys
 * are camelCase or custom_…, so this key can't clash with one.
 */
export const FOUND_IN = Object.freeze({ key: '@foundIn', label: 'Found in', type: 'source' });

const RANK = { high: 3, medium: 2, low: 1 };

/** Does this cell hold a value? (A field that wasn't found has no cell at all.) */
export const hasValue = (cell) => cell != null && cell.value != null && cell.value !== '';

/** Lower case without accents, for comparing text: "Adébáyọ̀" → "adebayo". */
export function fold(text) {
  return String(text ?? '')
    .normalize('NFD') // splits "é" into "e" plus an accent mark…
    .replace(/\p{M}/gu, '') // …and the marks are dropped
    .toLowerCase();
}

/** Records from the server → rows: the same values, plus the places each was found. */
export function toRows(records) {
  return records.map((record) => ({
    id: record.id,
    values: record.values,
    sources: [{ documentId: record.documentId, sourceName: record.sourceName, location: record.location }],
  }));
}

/** "staff-list.csv · row 4" */
export function placeText({ sourceName, location }) {
  return location ? `${sourceName} · ${location}` : sourceName;
}

/** A cell as text. The table, search, sort and exports all use this one form. */
export function cellText(row, column) {
  if (column.key === FOUND_IN.key) return row.sources.map(placeText).join('; ');
  const cell = row.values[column.key];
  return hasValue(cell) ? String(cell.value) : '';
}

// ── Merging duplicates ─────────────────────────────────────────────────────

/** The person's name, used to check that two records are about the same person. */
function personName(row) {
  const { fullName, firstName, lastName } = row.values;
  if (hasValue(fullName)) return String(fullName.value);
  return [firstName, lastName]
    .filter(hasValue)
    .map((cell) => cell.value)
    .join(' ');
}

/** "Ádá O. Obi" → ['ada', 'o', 'obi'] */
function nameWords(name) {
  return fold(name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Could these two names belong to one person? Yes when every word of the
 * shorter name is in the longer one, in any order: "Obi Ada" fits "Ada Obi",
 * and "Ada Obi" fits "Ada Ngozi Obi". An initial stands for a word ("A. Obi").
 * A missing name fits anything.
 */
export function namesFit(a, b) {
  const wordsA = nameWords(a);
  const wordsB = nameWords(b);
  if (!wordsA.length || !wordsB.length) return true;
  const [fewer, more] = wordsA.length <= wordsB.length ? [wordsA, wordsB] : [wordsB, wordsA];
  const sameWord = (x, y) => x === y || (x.length === 1 && y.startsWith(x)) || (y.length === 1 && x.startsWith(y));
  return fewer.every((word) => more.some((other) => sameWord(word, other)));
}

/**
 * What identifies a person: their email (in any case) and their phone number.
 * Phones compare their last 10 digits, so +2348031234567 and 0803 123 4567 match.
 */
function identityKeys(row) {
  const keys = [];
  const { email, phone } = row.values;
  if (hasValue(email)) keys.push(`email:${String(email.value).trim().toLowerCase()}`);
  const digits = hasValue(phone) ? String(phone.value).replace(/\D/g, '') : '';
  if (digits.length >= 7) keys.push(`phone:${digits.slice(-10)}`);
  return keys;
}

/** One row from several: per field the most confident value (on a tie, the first found). */
function combine(rows) {
  const values = {};
  for (const key of new Set(rows.flatMap((row) => Object.keys(row.values)))) {
    const cells = rows.map((row) => row.values[key]).filter(hasValue);
    if (!cells.length) continue;
    const best = cells.reduce((a, b) => ((RANK[b.confidence] ?? 0) > (RANK[a.confidence] ?? 0) ? b : a));
    // The other values found for this person, each once: shown when hovering the cell.
    const alternatives = [];
    for (const cell of cells) {
      const text = String(cell.value);
      if (fold(text) !== fold(best.value) && !alternatives.some((alt) => fold(alt) === fold(text))) alternatives.push(text);
    }
    values[key] = alternatives.length ? { ...best, alternatives } : best;
  }
  return { id: rows[0].id, values, sources: rows.flatMap((row) => row.sources) };
}

/**
 * Rows that share an email or a phone number become one row, unless their
 * names clash. A row's name is checked against every name already in a group,
 * so a record without a name can't chain two different people together.
 * @returns {{ rows: object[], merged: number }} merged: how many rows were folded into others
 */
export function mergeDuplicates(rows) {
  const position = new Map(rows.map((row, i) => [row, i]));
  const groups = []; // { order, rows, names, keys }
  const groupsByKey = new Map(); // identity key → the groups that have it
  const fits = (group, names) => names.every((name) => group.names.every((other) => namesFit(name, other)));
  const addKey = (group, key) => {
    if (!groupsByKey.has(key)) groupsByKey.set(key, []);
    const list = groupsByKey.get(key);
    if (!list.includes(group)) list.push(group);
    group.keys.add(key);
  };

  for (const row of rows) {
    const keys = identityKeys(row);
    const name = personName(row);
    const names = name ? [name] : [];
    // Groups sharing an email or phone with this row, whose names fit it, oldest first.
    const matches = [...new Set(keys.flatMap((key) => groupsByKey.get(key) ?? []))]
      .filter((group) => fits(group, names))
      .sort((a, b) => a.order - b.order);

    let group = matches[0];
    if (!group) {
      group = { order: groups.length, rows: [], names: [], keys: new Set() };
      groups.push(group);
    }
    // The row can link two groups (its email is in one, its phone in the other):
    // they join only if their names fit too.
    for (const other of matches.slice(1)) {
      if (!fits(group, other.names)) continue;
      group.rows.push(...other.rows);
      group.names.push(...other.names);
      for (const key of other.keys) {
        const list = groupsByKey.get(key);
        list.splice(list.indexOf(other), 1);
        addKey(group, key);
      }
      other.joined = true;
    }
    group.rows.push(row);
    group.names.push(...names);
    for (const key of keys) addKey(group, key);
  }

  const result = groups
    .filter((group) => !group.joined)
    .map((group) => (group.rows.length === 1 ? group.rows[0] : combine(group.rows.sort((a, b) => position.get(a) - position.get(b)))));
  return { rows: result, merged: rows.length - result.length };
}

// ── The ★ filter, search and sort ──────────────────────────────────────────

/**
 * Split rows into those with every ★ (required) field and those missing one.
 * @returns {{ complete: object[], incomplete: object[] }}
 */
export function splitByRequired(rows, requiredKeys) {
  if (!requiredKeys.length) return { complete: rows, incomplete: [] };
  const complete = [];
  const incomplete = [];
  for (const row of rows) (requiredKeys.every((key) => hasValue(row.values[key])) ? complete : incomplete).push(row);
  return { complete, incomplete };
}

/**
 * Each row's text in the given columns, folded for searching. It is built once
 * for a set of rows and columns, then reused for every letter you type.
 * @returns {Map<object, string>}
 */
export function searchIndex(rows, columns) {
  return new Map(rows.map((row) => [row, fold(columns.map((column) => cellText(row, column)).join('\n'))]));
}

/** The rows containing every word of the query, ignoring case and accents. */
export function searchRows(rows, query, index) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((row) => {
    const text = index.get(row) ?? '';
    return words.every((word) => text.includes(word));
  });
}

// Dictionary order that reads numbers inside text as numbers ("row 9" before "row 10")
// and ignores case and accents.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function sortValue(row, column) {
  const text = cellText(row, column);
  if (text === '') return null;
  if (column.type !== 'number') return text;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

/**
 * Rows ordered by one column. Numbers compare as numbers and text as above.
 * Dates are written 1990-03-12, which sorts correctly as text. Empty cells go
 * last in both directions, and rows that compare equal keep their order.
 * @param {{ key: string, dir: 'asc' | 'desc' } | null} sort
 */
export function sortRows(rows, sort, columns) {
  const column = sort && columns.find((c) => c.key === sort.key);
  if (!column) return rows;
  const direction = sort.dir === 'desc' ? -1 : 1;
  return rows
    .map((row) => ({ row, value: sortValue(row, column) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) return (a.value === null) - (b.value === null);
      return direction * (typeof a.value === 'number' ? a.value - b.value : collator.compare(a.value, b.value));
    })
    .map(({ row }) => row);
}

// ── Column order ───────────────────────────────────────────────────────────

/** A copy of `keys` with `key` moved to position `toIndex` (counted after it's taken out). */
export function moveKey(keys, key, toIndex) {
  if (!keys.includes(key)) return keys;
  const rest = keys.filter((k) => k !== key);
  const to = Math.max(0, Math.min(toIndex, rest.length));
  return [...rest.slice(0, to), key, ...rest.slice(to)];
}

/**
 * Where a column dropped on another column's heading lands, as a position for
 * moveKey: just before or just after `target`. "Found in" isn't in `keys`, and
 * it stays last, so a column dropped on it becomes the last field.
 * @param {'before' | 'after'} side which half of the heading it was dropped on
 */
export function dropIndex(keys, key, target, side) {
  if (target === key) return keys.indexOf(key); // dropped on itself: stays put
  const rest = keys.filter((k) => k !== key);
  const at = rest.indexOf(target);
  if (at === -1) return rest.length;
  return side === 'after' ? at + 1 : at;
}
