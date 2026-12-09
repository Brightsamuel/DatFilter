// Web pages, and Word documents (mammoth turns those into HTML first).
//
// The page becomes text with a line break wherever the page starts a new block,
// and a blank line around blocks that hold several lines (a profile card, a
// section), so each person's details stay together. Tables are sorted:
//   a list of people        -> its own table document, one record per row
//   a "Label | Value" form  -> "Label: value" lines in the text
//   anything else (layout)  -> read as part of the text
// The people data the page gives search engines (schema.org) becomes a table too.

import { load } from 'cheerio';
import { isKeyValueTable, isRecordsTable, keyValueText } from '../extract/rules/table.js';
import { decodeText } from '../lib/decode.js';
import { failedDocument, tableDocument, textDocument } from './documents.js';
import { peopleFromStructuredData } from './structured.js';
import { normalizeGrid } from './tables.js';

const SKIP = new Set([
  'head', 'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed',
  'img', 'picture', 'video', 'audio', 'map', 'button',
]);
const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details', 'dialog',
  'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5',
  'h6', 'header', 'hgroup', 'hr', 'legend', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary',
  'tbody', 'tfoot', 'thead', 'tr', 'ul',
]);
// Input boxes whose value is worth reading in a saved form.
const INPUT_TYPES = new Set(['', 'text', 'email', 'tel', 'date', 'number', 'search', 'url']);

const isCell = (node) => node.type === 'tag' && (node.name === 'td' || node.name === 'th');

function isHidden(node) {
  const a = node.attribs ?? {};
  return 'hidden' in a || a['aria-hidden'] === 'true' || /display\s*:\s*none/i.test(a.style ?? '');
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** <a href="mailto:ada@example.com">Email me</a> keeps the address that the text hides. */
function linkText(node, inner) {
  const href = (node.attribs.href ?? '').trim();
  const mail = /^mailto:([^?]+)/i.exec(href);
  if (mail && !inner.includes('@')) return `${inner} ${safeDecode(mail[1])} `;
  const tel = /^tel:(.+)/i.exec(href);
  if (tel && inner.replace(/\D/g, '').length < 7) return `${inner} ${safeDecode(tel[1])} `;
  return inner;
}

function inputValue(node) {
  const type = (node.attribs.type ?? '').toLowerCase();
  const value = (node.attribs.value ?? '').trim();
  return INPUT_TYPES.has(type) && value ? ` ${value} ` : '';
}

// Block boundaries while rendering. Neighbouring boundaries merge into one line
// break, or into a blank line when one of them wraps a block of several lines.
const LINE = '\u0001';
const PARAGRAPH = '\u0002';
const BOUNDARY_RUN = /\s*[\u0001\u0002][\s\u0001\u0002]*/g;

const lineCount = (s) => s.split(/[\n\u0001\u0002]/).filter((part) => part.trim()).length;

/** Tidy the rendered text: one space between words, one tab between cells, at most one blank line. */
function tidy(text) {
  return text
    .replace(BOUNDARY_RUN, (run) => (run.includes(PARAGRAPH) || (run.match(/\n/g)?.length ?? 0) >= 2 ? '\n\n' : '\n'))
    .split('\n')
    .map((line) => line.replace(/[^\S\t]+/g, ' ').replace(/ *\t[\t ]*/g, '\t').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// The element that apps built with React, Vue, Next, Nuxt, Gatsby, Angular or Blazor fill in.
const APP_ROOTS = '#root, #app, #__next, #__nuxt, #___gatsby, app-root';
const LITTLE_TEXT = 200; // characters: a page with more than this sent its text
const NEXT_TO_NOTHING = 20; // characters: "Loading…", or nothing at all

/**
 * A page that its scripts build in the browser: the HTML that arrives has little
 * text, plus a sign of an app waiting to run: an app element that is empty or
 * just says "Loading…", a "please turn on JavaScript" notice, or next to no text
 * but scripts. An app element that holds more was filled in by the site already.
 */
function looksBuiltByScript($, text) {
  if (text.length >= LITTLE_TEXT) return false;
  const roots = $(APP_ROOTS).toArray();
  if (roots.length) return roots.some((element) => $(element).text().trim().length < NEXT_TO_NOTHING);
  const noscript = $('noscript').text();
  if (/javascript/i.test(`${noscript} ${text}`) || /\bJS\b/.test(noscript)) return true;
  // Programs only: not data blocks such as <script type="application/ld+json">.
  const programs = $('script').filter((_, script) => /^(?:|module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i.test((script.attribs.type ?? '').trim()));
  return text.length < NEXT_TO_NOTHING && programs.length > 0;
}

/**
 * Turn an HTML page into documents: the page's text, one table document for
 * each table that lists people, and one for the page's schema.org people.
 * A web page that looks built by JavaScript gets `builtByScript: true` on its text.
 */
export function htmlToDocuments(name, html, sourceType, ctx) {
  const $ = load(html);
  const tables = [];

  const renderTable = (node) => {
    // This table's own rows, not those of tables inside its cells.
    const rowNodes = $(node).find('tr').filter((_, tr) => $(tr).closest('table')[0] === node).toArray();
    const grid = rowNodes.map((tr) => {
      const cells = [];
      for (const cell of tr.children.filter(isCell)) {
        const span = Math.min(Math.max(Number.parseInt(cell.attribs.colspan, 10) || 1, 1), 20);
        cells.push(render(cell, { plain: true }), ...Array(span - 1).fill(''));
      }
      return cells;
    });
    const firstCells = rowNodes[0]?.children.filter(isCell) ?? [];
    const thHeader = firstCells.length >= 2 && firstCells.every((c) => c.name === 'th');
    const { table } = normalizeGrid(grid, { hasHeader: thHeader || undefined });

    if (table.rows.length && isRecordsTable(table, ctx)) {
      tables.push(table);
      return PARAGRAPH;
    }
    if (table.rows.length && isKeyValueTable(table, ctx)) return `${PARAGRAPH}${keyValueText(table)}${PARAGRAPH}`;
    // Layout: read its cells as text (tables inside them are sorted in turn).
    return `${PARAGRAPH}${(node.children ?? []).map((child) => render(child)).join('')}${PARAGRAPH}`;
  };

  /**
   * The text of a node. `plain` reads any tables inside as text without
   * sorting them: used for the cells of a table that is being sorted.
   */
  function render(node, { pre = false, plain = false } = {}) {
    if (node.type === 'text') return pre ? node.data : node.data.replace(/\s+/g, ' ');
    if (node.type !== 'tag' && node.type !== 'root') return ''; // comments, scripts, styles
    const tag = node.name?.toLowerCase();
    if (tag && (SKIP.has(tag) || isHidden(node))) return '';
    if (tag === 'br') return '\n';
    if (tag === 'input') return inputValue(node);
    if (tag === 'select') return ` ${$(node).find('option[selected]').first().text()} `;
    if (tag === 'table' && !plain) return renderTable(node);

    const childOptions = { pre: pre || tag === 'pre', plain };
    const inner = (node.children ?? []).map((child) => render(child, childOptions)).join('');
    if (tag === 'a') return linkText(node, inner);
    if (tag === 'td' || tag === 'th') return `\t${inner}`;
    if (!BLOCK.has(tag)) return inner;
    if (plain) return ` ${inner} `;
    return lineCount(inner) > 1 ? `${PARAGRAPH}${inner}${PARAGRAPH}` : `${LINE}${inner}${LINE}`;
  }

  const text = tidy(render($.root()[0]));
  const people = peopleFromStructuredData($);
  const documents = [];
  if (text || (!tables.length && !people)) {
    // A page that sent a list of people, or people data, sent its content.
    const builtByScript = sourceType === 'html' && !tables.length && !people && looksBuiltByScript($, text);
    documents.push(textDocument(name, text, sourceType, builtByScript ? { builtByScript } : {}));
  }
  tables.forEach((table, i) => documents.push(tableDocument(`${name} › table ${i + 1}`, table, sourceType)));
  if (people) {
    documents.push(
      tableDocument(`${name} › people data`, people, sourceType, {
        note: 'From the people data the page gives search engines (schema.org).',
      }),
    );
  }
  return documents;
}

export default {
  id: 'html',
  label: 'Web page (HTML)',
  extensions: ['.html', '.htm', '.xhtml'],
  mimeTypes: ['text/html', 'application/xhtml+xml'],

  sniff(buffer) {
    const start = buffer.subarray(0, 1024).toString('utf8').replace(/^﻿/, '').trimStart().slice(0, 14).toLowerCase();
    return start.startsWith('<!doctype html') || start.startsWith('<html');
  },

  async read(input, ctx) {
    const { ok, text } = decodeText(input.buffer);
    if (!ok) return [failedDocument(input.name, 'html', 'unsupported', 'This file is binary, not a web page.')];
    return htmlToDocuments(input.name, text, 'html', ctx);
  },
};
