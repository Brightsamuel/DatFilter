// Runs one extraction request: read every input into documents, extract
// records from each document, and report what happened per document.

import { browser as defaultBrowser } from '../browser/index.js';
import { aiAvailable } from '../config.js';
import { resolveFields } from '../fields/index.js';
import { readFile, readPastedText } from '../sources/index.js';
import { readLink } from '../sources/links.js';
import { AiProblem, extractWithAi, startAi } from './ai.js';
import { buildLabelMatcher } from './rules/labels.js';
import { extractWithRules } from './rules/index.js';

const PREVIEW_CHARS = 300;

function preview(doc) {
  if (doc.kind === 'text') return doc.text.slice(0, PREVIEW_CHARS);
  if (doc.kind === 'table') return doc.table.rows.slice(0, 4).map((row) => row.join(' | ')).join('\n').slice(0, PREVIEW_CHARS);
  return '';
}

/** What the browser gets back about a document (not its whole content). */
function publicDocument(doc) {
  return {
    id: doc.id,
    name: doc.name,
    sourceType: doc.sourceType,
    url: doc.url ?? null,
    linkedFrom: doc.linkedFrom ?? null, // read by following a link from this address
    kind: doc.kind,
    status: doc.status,
    message: doc.message ?? null,
    note: doc.note ?? null,
    recordCount: doc.recordCount ?? 0,
    preview: doc.status === 'ok' ? preview(doc) : '',
  };
}

const SCRIPT_PAGE = 'This page is built by JavaScript, so its text isn’t in what the site sends.';
const BROWSER_ADVICE = {
  missing: `${SCRIPT_PAGE} The browser engine can read it, once it’s set up (see below).`,
  failed: `${SCRIPT_PAGE} The browser engine can read it, but setting it up failed (see below).`,
  installing: `${SCRIPT_PAGE} The browser engine is being set up: run again when it’s ready.`,
  ready: `${SCRIPT_PAGE} The browser engine is ready now: run again to read it.`,
};

/**
 * A page built by JavaScript in which no one was found: a link needs the browser;
 * a file or pasted page source can only be read through its link.
 */
function explainScriptPage(doc, ctx) {
  if (!doc.builtByScript || doc.recordCount > 0 || (doc.status !== 'ok' && doc.status !== 'empty')) return;
  if (doc.url) {
    doc.status = 'needs-browser';
    doc.message = BROWSER_ADVICE[ctx.browser.status().state] ?? BROWSER_ADVICE.missing;
  } else {
    const note = 'This page seems to be built by JavaScript, so its text isn’t here. To read it, add its link in the Links tab.';
    doc.note = doc.note ? `${doc.note} ${note}` : note;
  }
}

/**
 * @param {object} request
 * @param {{ name: string, mimetype: string, buffer: Buffer }[]} request.files
 * @param {string} request.text pasted text
 * @param {string[]} request.urls
 * @param {string[]} request.fields selected field keys
 * @param {object[]} request.customFields
 * @param {{ mode: 'rules'|'ai', recordMode: 'auto'|'single', dateOrder: 'DMY'|'MDY', followLinks?: boolean }} request.options
 * @param {object} [deps] injectable helpers: { today, fetch, lookup, now, sleep, aiClient, browser } for tests, and
 *   { signal }, which is aborted when the browser cancels (so AI requests stop too)
 */
export async function runExtraction(request, deps = {}) {
  const started = Date.now();
  const warnings = [];
  const { files = [], text = '', urls = [], fields, customFields = [], options } = request;
  const aiMode = options.mode === 'ai';

  const resolved = resolveFields(fields, customFields, warnings);
  const ctx = {
    ...resolved,
    patternFields: resolved.all.filter((f) => f.patterns?.length),
    matcher: buildLabelMatcher(resolved.all, warnings),
    recordMode: options.recordMode,
    dateOrder: options.dateOrder,
    today: deps.today ?? new Date(),
    warnings,
    deps,
    ai: aiMode ? startAi(deps) : null,
    browser: deps.browser ?? defaultBrowser,
    followLinks: Boolean(options.followLinks),
  };

  // 1. Read every input into documents. Links are downloaded side by side; the pages
  //    they link to (when asked) come right after each one.
  const documents = [];
  for (const file of files) documents.push(...(await readFile(file, ctx)));
  for (const fetched of await Promise.all(urls.map((url) => readLink(url, ctx)))) documents.push(...fetched);
  if (text.trim()) documents.push(...(await readPastedText(text, ctx)));
  documents.forEach((doc, i) => {
    doc.id = `d${i + 1}`;
  });

  // Images and scanned PDFs have no text: only AI mode can read them.
  for (const doc of documents) {
    if (doc.status === 'ok' && doc.kind === 'visual' && !aiMode) {
      doc.status = 'needs-ai';
      doc.message = aiAvailable()
        ? 'Only AI mode can read images and scans. Switch to AI mode and run again.'
        : 'Only AI mode can read images and scans, and it isn’t set up (see the README).';
    }
  }

  // 2. Extract records from each readable document. In AI mode, text and images go
  //    to Claude (several at once); tables keep being read by their columns.
  const extractOne = async (doc) => {
    if (doc.status !== 'ok') return [];
    // An app's empty page from a link: not worth sending to Claude (it'll need the browser).
    if (aiMode && doc.builtByScript && doc.url) return [];
    try {
      const found = aiMode && doc.kind !== 'table' ? await extractWithAi(doc, ctx) : extractWithRules(doc, ctx);
      found.forEach((record, i) => {
        record.id = `${doc.id}-r${i + 1}`;
      });
      doc.recordCount = found.length;
      return found;
    } catch (error) {
      if (error instanceof AiProblem) {
        doc.status = error.status;
        doc.message = error.message;
      } else {
        doc.status = 'error';
        doc.message = `Extraction failed: ${error.message}`;
        console.error(error);
      }
      return [];
    }
  };
  const records = (await Promise.all(documents.map(extractOne))).flat();
  for (const doc of documents) explainScriptPage(doc, ctx);

  return {
    documents: documents.map(publicDocument),
    records,
    warnings: [...new Set(warnings)],
    stats: {
      ms: Date.now() - started,
      mode: options.mode,
      documents: documents.length,
      records: records.length,
    },
  };
}
