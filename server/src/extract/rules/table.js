// Rules extractor for tables (CSV, Excel, JSON lists): one record per row.
//
// Each column is matched to a field, strongest evidence first:
//   1. its header    "E-mail Address" -> email                        high confidence
//   2. its content   a column that's mostly email addresses is email  medium
// Values still missing from a row are then looked for in its other cells (medium).
// A two-column "Label | Value" sheet is really a form, so it is read like text.

import { KIN_WORDS, NEXT_OF_KIN_REMAP, QUALIFIERS } from '../../fields/vocabulary.js';
import { isLikelyPhone, normalizeDateOfBirth, normalizeEmail, normalizePhone } from '../../lib/normalize.js';
import { wordsKey } from '../../lib/text.js';
import { PATH_SEPARATOR } from '../../sources/tables.js';
import { matchHeader } from './labels.js';
import { looksLikeNameLine } from './names.js';
import { findPatternHits } from './patterns.js';
import { finalizeRecords } from './records.js';
import { extractFromText, patternConfidence, splitKinValue } from './text.js';

const HEADER_SCAN_ROWS = 5; // how far down a header row may sit, below title rows
const SAMPLE_SIZE = 200; // cells looked at to guess a column's field from its content
const CONTENT_SHARE = 0.7; // share of those cells that must fit
const SNIPPET_LENGTH = 160;
const NAME_FIELDS = ['fullName', 'firstName', 'lastName'];
const KIN_FIELDS = new Set(['nextOfKinName', 'nextOfKinPhone']);

const share = (sample, test) => sample.filter(test).length / sample.length;

function isPhone(value) {
  const phone = normalizePhone(value);
  return phone !== null && isLikelyPhone(phone);
}

/** A cell that is clearly data, never a column title. */
function looksLikeValue(cell) {
  return (
    normalizeEmail(cell) !== null ||
    isPhone(cell) ||
    /\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/.test(cell) || // a date
    /^[\d\s.,]+$/.test(cell) // a number
  );
}

// ---------------------------------------------------------------------------
// What each column holds

// As a JSON parent key these just mean "this record": "user › email".
const CONTAINER_WORDS = new Set(['user', 'account']);
// A JSON key that holds its parent's value: "dob › date", "phone › number".
const VALUE_KEYS = new Set(['value', 'date', 'text', 'number', 'no', 'full', 'formatted', 'display']);

/**
 * Nested JSON keys arrive as paths: "contact › email", "name › first",
 * "nextOfKin › phone", "employer › name". The last key says what the value
 * is; the keys above it say whose value it is.
 */
function matchPath(header, matcher) {
  const keys = header.split(PATH_SEPARATOR).map(wordsKey).filter(Boolean);
  let leaf = keys.pop() ?? '';
  let match = matchHeader(leaf, matcher);
  if (keys.length && VALUE_KEYS.has(leaf)) {
    leaf = keys.pop(); // "dob › date" is the date of birth
    match = matchHeader(leaf, matcher);
  } else if (keys.length && match === null) {
    leaf = `${leaf} ${keys.pop()}`; // "name › first" is the first name
    match = matchHeader(leaf, matcher);
  }
  if (!match?.field || !keys.length) return match;

  const parentWords = keys.join(' ').split(' ');
  if (parentWords.some((w) => KIN_WORDS.has(w))) {
    const field = NEXT_OF_KIN_REMAP[match.field];
    return field ? { field } : { ignored: true };
  }
  const foreign =
    parentWords.some((w) => QUALIFIERS.has(w) && !CONTAINER_WORDS.has(w)) ||
    keys.some((key) => matchHeader(key, matcher)?.ignored);
  return foreign ? { ignored: true } : match;
}

function matchColumn(header, matcher) {
  if (!header) return null;
  return header.includes(PATH_SEPARATOR) ? matchPath(header, matcher) : matchHeader(header, matcher);
}

/** "Referee", "Spouse", "Company Phone": a column about someone or something else. */
function isAboutSomeoneElse(header) {
  return wordsKey(header)
    .split(' ')
    .some((w) => KIN_WORDS.has(w) || (QUALIFIERS.has(w) && !CONTAINER_WORDS.has(w)));
}

/**
 * Where the header row and the data are. Title rows above the header
 * ("Staff list, March 2024") are skipped.
 * @returns {{ headerRow: number, dataStart: number }} headerRow is -1 when there is no header
 */
export function findLayout(table, ctx) {
  const { rows } = table;
  if (table.hasHeader !== undefined) {
    return table.hasHeader ? { headerRow: 0, dataStart: 1 } : { headerRow: -1, dataStart: 0 };
  }
  const width = rows[0].length;
  const filled = (row) => row.filter(Boolean);
  const scanEnd = Math.min(HEADER_SCAN_ROWS, rows.length - 1); // a header needs data below it

  // 1. The row near the top with the most known column titles, before any data.
  let best = -1;
  let bestCount = 0;
  for (let r = 0; r < scanEnd; r += 1) {
    const cells = filled(rows[r]);
    if (cells.some(looksLikeValue)) break; // the data has started
    if (cells.length < Math.min(2, width)) continue; // a title, not a header
    const known = cells.filter((cell) => matchColumn(cell, ctx.matcher) !== null).length;
    if (known > bestCount) {
      best = r;
      bestCount = known;
    }
  }
  if (best !== -1) return { headerRow: best, dataStart: best + 1 };

  // 2. No known titles. Skip title rows (one filled cell above wider rows), then judge the next row.
  const firstWide = rows.findIndex((row, i) => i < HEADER_SCAN_ROWS && filled(row).length >= 2);
  const r = firstWide > 0 ? firstWide : 0;
  const cells = filled(rows[r]);
  const isHeader =
    r < rows.length - 1 &&
    !cells.some(looksLikeValue) &&
    !cells.some((cell) => looksLikeNameLine(cell)) && // "Ada Obi" is a person, not a title
    cells.every((cell) => cell.length <= 40);
  return isHeader ? { headerRow: r, dataStart: r + 1 } : { headerRow: -1, dataStart: r };
}

/** 1, 2, 3... is a row number, not an age. */
function looksLikeAges(sample) {
  if (share(sample, (v) => /^\d{1,3}$/.test(v) && +v >= 1 && +v <= 120) < 0.9) return false;
  const numbers = sample.map(Number);
  return !numbers.every((n, i) => i === 0 || n === numbers[i - 1] + 1);
}

/**
 * Guess a column's field from its values. Dates and ages are only guessed in
 * tables without a header: under an unknown header they are more likely other
 * dates and numbers ("Joined", "Score").
 */
function profileColumn(sample, { hasHeader, mapped }, ctx) {
  const tests = [
    ['email', 'medium', (v) => normalizeEmail(v) !== null],
    ['phone', 'medium', isPhone],
  ];
  for (const field of ctx.all) {
    if (field.custom && field.patterns.length) {
      tests.push([field.key, 'medium', (v) => !findPatternHits(v, ctx, [field]).next().done]);
    }
  }
  if (!hasHeader) tests.push(['dateOfBirth', 'low', (v) => normalizeDateOfBirth(v, ctx) !== null]);

  for (const [field, confidence, test] of tests) {
    if (!mapped.has(field) && share(sample, test) >= CONTENT_SHARE) return { field, confidence, method: 'content' };
  }
  if (!NAME_FIELDS.some((key) => mapped.has(key)) && share(sample, (v) => looksLikeNameLine(v.replace(/,/g, ' '))) >= CONTENT_SHARE) {
    return { field: 'fullName', confidence: 'medium', method: 'content' };
  }
  if (!hasHeader && !mapped.has('age') && looksLikeAges(sample)) return { field: 'age', confidence: 'low', method: 'content' };
  return null;
}

function mapColumns(table, layout, ctx) {
  const { rows } = table;
  const hasHeader = layout.headerRow !== -1;
  const titles = hasHeader ? rows[layout.headerRow] : rows[0].map(() => '');
  const data = rows.slice(layout.dataStart);
  const columns = titles.map((title, index) => ({
    index,
    header: title || `Column ${index + 1}`,
    field: null,
    ignored: false,
  }));

  // 1. By header
  for (const column of columns) {
    const match = matchColumn(titles[column.index], ctx.matcher);
    if (match?.field) Object.assign(column, { field: match.field, onlyIn: match.onlyIn, confidence: 'high', method: 'column' });
    else if (match?.ignored || (titles[column.index] && isAboutSomeoneElse(titles[column.index]))) column.ignored = true;
  }
  // "Relationship" is the next of kin's only when the table has next-of-kin columns.
  const hasKin = columns.some((c) => KIN_FIELDS.has(c.field) && !c.onlyIn);
  for (const column of columns) {
    if (column.onlyIn && !(column.onlyIn === 'nextOfKin' && hasKin)) Object.assign(column, { field: null, ignored: true });
  }

  // 2. By content, for the columns the header didn't explain
  const mapped = new Set(columns.filter((c) => c.field).map((c) => c.field));
  for (const column of columns) {
    if (column.field || column.ignored) continue;
    const sample = [];
    for (const row of data) {
      if (row[column.index]) sample.push(row[column.index]);
      if (sample.length >= SAMPLE_SIZE) break;
    }
    if (!sample.length) continue;
    const guess = profileColumn(sample, { hasHeader, mapped }, ctx);
    if (guess) {
      Object.assign(column, guess);
      mapped.add(guess.field);
    }
  }
  return columns;
}

// ---------------------------------------------------------------------------
// Values

/** The values in one mapped cell. A next-of-kin cell may hold a name, relationship and phone. */
function cellValues(column, raw, ctx) {
  if (column.field === 'nextOfKinName') {
    const kin = splitKinValue(raw); // "Mary Okafor (Mother), 0803 123 4567"
    const out = [];
    const name = kin.name && ctx.byKey.get('nextOfKinName').normalize(kin.name, ctx);
    const relationship = kin.relationship && ctx.byKey.get('nextOfKinRelationship').normalize(kin.relationship, ctx);
    if (name) out.push({ field: 'nextOfKinName', value: name, confidence: column.confidence });
    // A dedicated Relationship or Phone column, if there is one, wins over these.
    if (relationship) out.push({ field: 'nextOfKinRelationship', value: relationship, confidence: 'medium' });
    if (kin.phone) out.push({ field: 'nextOfKinPhone', value: kin.phone, confidence: 'medium' });
    return out;
  }
  const value = ctx.byKey.get(column.field).normalize(raw, ctx);
  return value === null ? [] : [{ field: column.field, value, confidence: column.confidence }];
}

const unitOf = (table) => table.unit ?? 'row';

// Just "row 5": the record's sourceName already says which file and sheet.
function locateRow(table, index) {
  return `${unitOf(table)} ${table.rowNumbers[index]}`;
}

// ---------------------------------------------------------------------------
// Key-value tables: | Name | Ada Obi |  or  | Name | Ada Obi | Age | 32 |

/** "Name | Ada Obi" rows: the first column holds labels, so this is a form, not a list. */
export function isKeyValueTable(table, ctx) {
  const width = table.rows[0]?.length;
  if ((width !== 2 && width !== 4) || table.rows.length < 2 || table.hasHeader) return false;
  if (ctx.matcher.lookup(table.rows[0][1])) return false; // "Name | Email" is a header row
  const labelColumns = width === 2 ? [0] : [0, 2];
  let labels = 0;
  let total = 0;
  for (const row of table.rows) {
    for (const c of labelColumns) {
      if (!row[c]) continue;
      total += 1;
      if (/[:：]$/.test(row[c]) || ctx.matcher.lookup(row[c])) labels += 1;
    }
  }
  return total > 0 && labels / total >= 0.5;
}

/** One line per row: "Name: Ada Obi<tab>Age: 32". */
export function keyValueText(table) {
  return table.rows
    .map((cells) => {
      const pairs = [];
      for (let i = 0; i < cells.length; i += 2) {
        const label = cells[i].replace(/\s*[:：]$/, '');
        const value = cells[i + 1] ?? '';
        if (label) pairs.push(value ? `${label}: ${value}` : label);
        else if (value) pairs.push(value);
      }
      return pairs.join('\t');
    })
    .join('\n');
}

/**
 * Is this a list of people? Web pages and Word documents also use tables for
 * layout, so only a table with a header and a known column, or at least two
 * columns that hold person fields, counts. Other tables are read as text.
 */
export function isRecordsTable(table, ctx) {
  const { rows } = table;
  if (rows.length < 2 || rows[0].length < 2 || isKeyValueTable(table, ctx)) return false;
  if (rows.some((row) => row.some((cell) => cell.length > 200))) return false; // paragraphs: layout
  const layout = findLayout(table, ctx);
  if (layout.dataStart >= rows.length) return false;
  const mapped = mapColumns(table, layout, ctx).filter((c) => c.field).length;
  return mapped >= (layout.headerRow === -1 ? 2 : 1);
}

function locateRows(table, hits) {
  const last = table.rowNumbers.length - 1;
  const numbers = hits.map((h) => table.rowNumbers[Math.min(h.line, last)]);
  const first = Math.min(...numbers);
  const end = Math.max(...numbers);
  return first === end ? `${unitOf(table)} ${first}` : `${unitOf(table)}s ${first}–${end}`;
}

// ---------------------------------------------------------------------------

export function extractFromTable(doc, ctx) {
  const { table } = doc;
  if (!table.rows.length || !table.rows[0].length) return [];

  if (isKeyValueTable(table, ctx)) {
    const textDoc = { ...doc, kind: 'text', text: keyValueText(table) };
    return extractFromText(textDoc, ctx, { locate: (hits) => locateRows(table, hits) });
  }

  const layout = findLayout(table, ctx);
  const columns = mapColumns(table, layout, ctx);
  const leftover = columns.filter((c) => !c.field && !c.ignored);
  const headerRow = layout.headerRow === -1 ? null : table.rows[layout.headerRow];
  const snippet = (column, raw) => `${column.header}: ${raw}`.slice(0, SNIPPET_LENGTH);

  const records = [];
  for (let r = layout.dataStart; r < table.rows.length; r += 1) {
    const row = table.rows[r];
    if (headerRow && row.every((cell, i) => cell === headerRow[i])) continue; // the header, repeated
    const hits = [];
    for (const column of columns) {
      const raw = column.field && row[column.index];
      if (!raw) continue;
      for (const found of cellValues(column, raw, ctx)) {
        hits.push({ ...found, method: column.method, snippet: snippet(column, raw), line: r });
      }
    }
    // Values the mapped columns didn't give: look in the other cells ("Contact: ada@example.com").
    const have = new Set(hits.map((h) => h.field));
    const missing = ctx.patternFields.filter((f) => !have.has(f.key));
    for (const column of leftover) {
      const raw = row[column.index];
      if (!raw || !missing.length) continue;
      for (const found of findPatternHits(raw, ctx, missing)) {
        const confidence = patternConfidence(found.field, found.value);
        hits.push({ ...found, confidence, method: 'pattern', snippet: snippet(column, raw), line: r });
      }
    }
    records.push(...finalizeRecords([hits], ctx, doc, () => locateRow(table, r)));
  }
  return records;
}
