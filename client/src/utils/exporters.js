// What the results table shows, as files and as clipboard content. Plain
// JavaScript with no Vue in it: the Export menu (components/ExportMenu.vue)
// calls these, and client/test/exporters.test.js checks them directly.
//
// Every format takes the same two things from the results store:
//   rows     every row the table shows (search and ★ filter applied), on all pages, in order
//   columns  the columns shown, in your order ("Found in" only if it's shown)
// Each cell is written as cellText() gives it, so a file holds what you saw.

import { FOUND_IN, cellText, hasValue, placeText } from './records.js';

export const MIME = {
  csv: 'text/csv;charset=utf-8',
  json: 'application/json',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

// ── Keeping spreadsheets from running a cell as a formula ──────────────────

const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?\d+(?:\.\d+)?$/;

/**
 * Spreadsheets run text that starts with =, +, - or @ as a formula, and a
 * document could contain such text on purpose ("=HYPERLINK(…)"). A ' in front
 * keeps it as text. Plain numbers are safe and left alone, so a phone number
 * such as +2348031234567 stays as it is.
 */
export function guardFormula(text) {
  return FORMULA_START.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text;
}

// ── CSV ────────────────────────────────────────────────────────────────────

/** Quotes around a value that holds a comma, a quote or a line break; quotes inside are doubled. */
function csvField(text) {
  const safe = guardFormula(text);
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * Comma-separated values, headings first. The file starts with a byte-order
 * mark, which tells Excel it's UTF-8 (without it "Adébáyọ̀" comes out garbled),
 * and uses Windows line endings, which every program reads.
 */
export function toCSV(rows, columns) {
  const lines = [
    columns.map((column) => column.label),
    ...rows.map((row) => columns.map((column) => cellText(row, column))),
  ];
  return `﻿${lines.map((cells) => cells.map(csvField).join(',')).join('\r\n')}\r\n`;
}

// ── JSON ───────────────────────────────────────────────────────────────────

/**
 * A list with one object per person, keyed by field key in column order
 * ("fullName", "email", … "foundIn"). Unlike the other formats, values keep
 * their type: Age is a number, a missing value is null, and "Found in" is a list.
 */
export function toJSON(rows, columns) {
  const people = rows.map((row) =>
    Object.fromEntries(
      columns.map((column) => {
        if (column.key === FOUND_IN.key) return ['foundIn', row.sources.map(placeText)];
        const cell = row.values[column.key];
        return [column.key, hasValue(cell) ? cell.value : null];
      }),
    ),
  );
  return `${JSON.stringify(people, null, 2)}\n`;
}

// ── Excel ──────────────────────────────────────────────────────────────────

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A cell for Excel: Age as a number, a date as a real date, anything else as text. */
function xlsxCell(row, column) {
  const text = cellText(row, column);
  if (text === '') return null;
  if (column.type === 'number' && PLAIN_NUMBER.test(text)) return { value: Number(text), type: Number };
  const date = column.type === 'date' && ISO_DATE.exec(text);
  if (date) {
    const [, year, month, day] = date.map(Number);
    return { value: new Date(Date.UTC(year, month - 1, day)), type: Date, format: 'yyyy-mm-dd' };
  }
  // Format "@" is Excel's Text format: "08031234567" keeps its 0 instead of becoming a number.
  // Text cells are never run as formulas, so they need no guard.
  return { value: text, type: String, format: '@' };
}

/** Wide enough for the longest value (in characters), within reason. */
function columnWidth(rows, column) {
  let longest = column.label.length + 2; // the heading is bold
  for (const row of rows) longest = Math.max(longest, cellText(row, column).length);
  return Math.min(Math.max(longest + 2, 8), 60);
}

/**
 * An Excel workbook with one sheet: a bold, frozen heading row, then the people.
 * @returns {Promise<Blob>}
 */
export async function toXlsx(rows, columns) {
  // The Excel writer is large and most visits never need it. A dynamic import()
  // loads it the first time it's used; Vite builds it into a separate file (a
  // "chunk") so it isn't part of what every page load downloads.
  const { default: writeExcelFile } = await import('write-excel-file/universal');
  const heading = columns.map((column) => ({ value: column.label, type: String, fontWeight: 'bold' }));
  const data = [heading, ...rows.map((row) => columns.map((column) => xlsxCell(row, column)))];
  return writeExcelFile(data, {
    sheet: 'People',
    columns: columns.map((column) => ({ width: columnWidth(rows, column) })),
    stickyRowsCount: 1,
  }).toBlob();
}

// ── Copying ────────────────────────────────────────────────────────────────

/** Text for pasting: one line per row, cells separated by tabs (what spreadsheets expect). */
export function toTSV(rows, columns) {
  const clean = (text) => guardFormula(text.replace(/[\t\r\n]+/g, ' ')); // a tab or line break would split the cell
  const lines = [
    columns.map((column) => column.label),
    ...rows.map((row) => columns.map((column) => cellText(row, column))),
  ];
  return lines.map((cells) => cells.map(clean).join('\t')).join('\r\n');
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ENTITIES[c]);

/**
 * The same table as HTML, which spreadsheets, word processors and email
 * programs paste as a real table. mso-number-format:\@ is Excel's way of
 * marking a cell as text, so a phone number keeps its leading 0 or +.
 */
export function toHTMLTable(rows, columns) {
  const asText = (column) => column.type !== 'number' && column.type !== 'date';
  const td = (column, text) =>
    `<td${asText(column) ? ' style="mso-number-format:\\@"' : ''}>${escapeHtml(guardFormula(text))}</td>`;
  const head = columns.map((column) => `<th>${escapeHtml(guardFormula(column.label))}</th>`).join('');
  const body = rows.map((row) => `<tr>${columns.map((column) => td(column, cellText(row, column))).join('')}</tr>`).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/**
 * Put the table on the clipboard as both HTML and plain text: the program you
 * paste into takes the one it understands. Where the browser can only copy
 * plain text, it copies that.
 */
export async function toClipboard(rows, columns) {
  const text = toTSV(rows, columns);
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      const html = toHTMLTable(rows, columns);
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' }),
        }),
      ]);
      return;
    } catch {
      // Some browsers refuse HTML: plain text below.
    }
  }
  await navigator.clipboard.writeText(text);
}

// ── Saving a file ──────────────────────────────────────────────────────────

/** Save a file: make a link to the data and click it from code. */
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser reads the data after the click, so let go of it a little later.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** "datfilter-2026-12-05.csv": today's date where you are. */
export function exportFileName(extension, date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `datfilter-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.${extension}`;
}
