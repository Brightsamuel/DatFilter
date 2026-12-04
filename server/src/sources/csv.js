import Papa from 'papaparse';
import { decodeText } from '../lib/decode.js';
import { failedDocument, tableDocument } from './documents.js';
import { normalizeGrid } from './tables.js';

const SAMPLE_BYTES = 64 * 1024;
const SAMPLE_ROWS = 50;
// A cell like "Name: Ada Obi" is a filled-in form written as text, not a table cell.
const LABELLED_CELL = /^\s*\p{L}[\p{L}\p{N} .'’()/-]{0,40}[:：]\s+\S/u;

/**
 * Does this text look like a table? It does when its first lines split into the
 * same number of cells (2 or more) on a comma, tab, semicolon or "|", and the
 * cells aren't "Label: value" pairs. Spreadsheet cells copied and pasted come
 * out tab-separated, so they pass too.
 * @param {string} text
 * @param {{ partial?: boolean }} [options] partial: the text was cut off, so its last row may be too
 */
export function looksLikeTable(text, { partial = false } = {}) {
  const { data, errors } = Papa.parse(text, {
    preview: SAMPLE_ROWS,
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', '\t', ';', '|'],
  });
  const rows = partial && data.length < SAMPLE_ROWS ? data.slice(0, -1) : data;
  if (errors.length || rows.length < 2) return false; // no delimiter found, or broken quotes
  const width = rows[0].length;
  if (width < 2 || rows.some((row) => row.length !== width)) return false;
  const cells = rows.flat();
  return cells.filter((cell) => LABELLED_CELL.test(cell)).length < cells.length / 4;
}

/** CSV and TSV files. The delimiter (, ; tab |) is detected automatically. */
export default {
  id: 'csv',
  label: 'CSV / TSV',
  extensions: ['.csv', '.tsv', '.tab'],
  mimeTypes: ['text/csv', 'text/tab-separated-values', 'application/csv'],

  // Only a guess: a file whose name says something else (notes.txt) stays what its name says.
  sniff(buffer) {
    const { ok, text } = decodeText(buffer.subarray(0, SAMPLE_BYTES));
    return ok && looksLikeTable(text, { partial: buffer.length > SAMPLE_BYTES }) ? 'maybe' : false;
  },

  async read(input) {
    const { ok, text } = decodeText(input.buffer);
    if (!ok) return [failedDocument(input.name, 'csv', 'unsupported', 'This file is binary, not CSV text.')];
    const parsed = Papa.parse(text, {
      skipEmptyLines: 'greedy',
      delimiter: input.ext === '.tsv' || input.ext === '.tab' ? '\t' : '',
    });
    const { table, note } = normalizeGrid(parsed.data);
    return [tableDocument(input.name, table, 'csv', note ? { note } : {})];
  },
};
