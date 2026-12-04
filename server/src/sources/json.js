import { decodeText } from '../lib/decode.js';
import { failedDocument, tableDocument, textDocument } from './documents.js';
import { normalizeGrid, PATH_SEPARATOR } from './tables.js';

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The first list of objects in the data, searching nested objects too ({ data: { people: [...] } }). */
function findRecordList(data, depth = 0) {
  if (Array.isArray(data) && data.length && data.every(isPlainObject)) return data;
  if (depth >= 4 || data === null || typeof data !== 'object') return null;
  for (const value of Object.values(data)) {
    const found = findRecordList(value, depth + 1);
    if (found) return found;
  }
  return null;
}

// An object under one of these keys is an address made of parts.
const ADDRESS_KEY = /address|addr$|residence|location/i;
// Parts of an address object that aren't part of the written address.
const NOT_ADDRESS_PART = /^(?:coord\w*|geo\w*|lat\w*|lng|lon|long\w*|time\w*|zone|offset|id|type)$/i;

/** { street: { number: 12, name: 'Allen Avenue' }, city: 'Ikeja' } -> "12 Allen Avenue, Ikeja" */
function joinAddress(value, separator = ', ') {
  const parts = [];
  for (const [key, part] of Object.entries(value)) {
    if (NOT_ADDRESS_PART.test(key) || part === null || part === '') continue;
    if (isPlainObject(part)) parts.push(joinAddress(part, ' '));
    else if (typeof part !== 'object') parts.push(String(part));
  }
  return parts.filter(Boolean).join(separator);
}

/** { name: 'Ada', contact: { email: 'a@b.c' } } -> { name: 'Ada', 'contact › email': 'a@b.c' } */
function flatten(object, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(object)) {
    const path = prefix ? `${prefix}${PATH_SEPARATOR}${key}` : key;
    if (isPlainObject(value)) {
      if (ADDRESS_KEY.test(key)) out[path] = joinAddress(value);
      else flatten(value, path, out);
    } else if (Array.isArray(value)) {
      out[path] = value.every((v) => v === null || typeof v !== 'object') ? value.join(', ') : JSON.stringify(value);
    } else {
      out[path] = value;
    }
  }
  return out;
}

/**
 * Parse JSON, JSON Lines (one object per line), or items copied out of a list
 * without its brackets ("{...},\n{...},"). Returns { data }, or null if it's none of these.
 */
export function parseJson(text) {
  const t = text.trim();
  if (t[0] !== '{' && t[0] !== '[') return null; // JSON data starts with { or [
  const attempts = [
    () => JSON.parse(t),
    () => {
      const lines = t.split(/\r?\n/).filter((line) => line.trim());
      if (lines.length < 2) throw new Error('not JSON Lines');
      return lines.map((line) => JSON.parse(line));
    },
    () => {
      if (t[0] !== '{') throw new Error('not list items');
      return JSON.parse(`[${t.replace(/,$/, '')}]`);
    },
  ];
  for (const attempt of attempts) {
    try {
      return { data: attempt() };
    } catch {
      // try the next way
    }
  }
  return null;
}

// sniff() has to parse a whole file to be sure it's JSON, so it keeps the result
// for read(). A WeakMap forgets an entry once its file's buffer is no longer used.
const parsedFiles = new WeakMap(); // buffer -> { ok, text, json }

function parseFile(buffer) {
  if (!parsedFiles.has(buffer)) {
    const { ok, text } = decodeText(buffer);
    parsedFiles.set(buffer, { ok, text, json: ok ? parseJson(text) : null });
  }
  return parsedFiles.get(buffer);
}

/** JSON: a list of people becomes a table (keys are the columns); anything else is read as text. */
export default {
  id: 'json',
  label: 'JSON',
  extensions: ['.json', '.jsonl', '.ndjson'],
  mimeTypes: ['application/json', 'application/x-ndjson'],

  // Recognised by content whatever the file is called, and in pasted text.
  sniff(buffer) {
    const start = decodeText(buffer.subarray(0, 512)).text.trimStart(); // a quick look first
    if (start[0] !== '{' && start[0] !== '[') return false;
    return parseFile(buffer).json !== null;
  },

  async read(input) {
    const { ok, text, json } = parseFile(input.buffer);
    if (!ok) return [failedDocument(input.name, 'json', 'unsupported', 'This file is binary, not JSON text.')];
    if (!json) return [textDocument(input.name, text, 'json', { note: 'Not valid JSON, so it was read as plain text.' })];

    const { data } = json;
    const list = findRecordList(data) ?? (isPlainObject(data) ? [data] : null);
    if (!list) return [textDocument(input.name, JSON.stringify(data, null, 2), 'json')];

    const items = list.map((item) => flatten(item));
    const headers = [...new Set(items.flatMap((item) => Object.keys(item)))];
    const grid = [headers, ...items.map((item) => headers.map((h) => item[h]))];
    const { table, note } = normalizeGrid(grid, { firstRowNumber: 0, unit: 'item', hasHeader: true });
    return [tableDocument(input.name, table, 'json', note ? { note } : {})];
  },
};
