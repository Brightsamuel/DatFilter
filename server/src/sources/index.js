// The source registry: picks the right adapter for each input.
//
// An adapter looks like:
//   {
//     id: 'csv', label: 'CSV / TSV',
//     extensions: ['.csv'], mimeTypes: ['text/csv'],
//     sniff(buffer) { ... },          // optional: recognise the content itself. Return true when
//                                     // sure (a PDF header, valid JSON), 'maybe' when it only looks right
//     async read(input, ctx) { ... }  // -> array of documents (see documents.js)
//   }
// To support a new kind of source, write an adapter and add it to ADAPTERS.

import { decodeText } from '../lib/decode.js';
import { failedDocument, textDocument } from './documents.js';
import csv from './csv.js';
import docx from './docx.js';
import excel from './excel.js';
import html from './html.js';
import image from './image.js';
import json from './json.js';
import pdf from './pdf.js';
import text from './text.js';

const ADAPTERS = [text, csv, excel, json, pdf, docx, html, image];
// Pasted text can only be one of the text formats.
const PASTE_ADAPTERS = [json, csv, html];

/** For /api/meta: what the app can read. */
export function listSources() {
  return ADAPTERS.map(({ id, label, extensions }) => ({ id, label, extensions }));
}

export function extensionOf(name) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name ?? '');
  return m ? `.${m[1].toLowerCase()}` : '';
}

/**
 * Pick the adapter that scores best:
 *   3    its sniff() is sure about the content
 *   2    the file name's extension is one of its own
 *   1.5  its sniff() says 'maybe': that beats a vague MIME type but not an
 *        extension, so notes.txt stays text even if its lines have commas
 *   1    the MIME type the browser or website sent
 * @returns {{ adapter: object, byContent: boolean } | null} byContent: the content decided, not the name
 */
export function pickAdapter(input, adapters = ADAPTERS) {
  let best = null;
  for (const adapter of adapters) {
    const sniffed = adapter.sniff?.(input.buffer) ?? false;
    let score = 0;
    if (sniffed === true) score = 3;
    else if (input.ext && adapter.extensions.includes(input.ext)) score = 2;
    else if (sniffed === 'maybe') score = 1.5;
    else if (input.mimetype && adapter.mimeTypes.includes(input.mimetype)) score = 1;
    if (score > (best?.score ?? 0)) best = { adapter, score };
  }
  return best && { adapter: best.adapter, byContent: best.score === 3 || best.score === 1.5 };
}

function supportedList() {
  return ADAPTERS.map((a) => a.label).join(', ');
}

/** Read with the chosen adapter. Never throws: problems become a document with a status. */
async function readWith({ adapter, byContent }, input, ctx) {
  let documents;
  try {
    documents = await adapter.read(input, ctx);
  } catch (error) {
    return [failedDocument(input.name, adapter.id, 'error', `Couldn't read this file: ${error.message}`)];
  }
  // Say so when the content decided how to read it, and neither the name nor the
  // type the browser or website sent said so (a website's "text/html" is enough).
  if (byContent && !adapter.extensions.includes(input.ext) && !adapter.mimeTypes.includes(input.mimetype)) {
    const note = `Recognised from its content as ${adapter.label}.`;
    for (const doc of documents) doc.note = doc.note ? `${note} ${doc.note}` : note;
  }
  return documents;
}

/**
 * Read an uploaded (or downloaded) file into documents.
 * Never throws for a bad file: problems become a document with a status.
 * @param {{ name: string, mimetype?: string, buffer: Buffer }} file
 */
export async function readFile(file, ctx) {
  const input = {
    name: file.name,
    buffer: file.buffer,
    mimetype: String(file.mimetype ?? '').split(';')[0].trim().toLowerCase(),
    ext: extensionOf(file.name),
  };
  const picked = pickAdapter(input);
  if (picked) return readWith(picked, input, ctx);

  // No adapter: read it as plain text if it is text.
  const sourceType = input.ext ? input.ext.slice(1) : 'file';
  const decoded = decodeText(input.buffer);
  if (decoded.ok) return [textDocument(input.name, decoded.text, sourceType, { note: 'Read as plain text.' })];
  return [
    failedDocument(
      input.name,
      sourceType,
      'unsupported',
      `Can't read ${input.ext || 'this kind of'} file. Supported: ${supportedList()}. Other text-based files are read as plain text.`,
    ),
  ];
}

/**
 * Pasted text is recognised by its content, like a file without a name: JSON,
 * spreadsheet cells (CSV / TSV) or a web page's source. Anything else is text.
 */
export async function readPastedText(text, ctx) {
  const input = { name: 'Pasted text', buffer: Buffer.from(text, 'utf8'), mimetype: '', ext: '' };
  const picked = pickAdapter(input, PASTE_ADAPTERS);
  if (!picked) return [textDocument(input.name, text, 'paste')];
  const documents = await readWith(picked, input, ctx);
  return documents.map((doc) => ({ ...doc, sourceType: 'paste' }));
}
