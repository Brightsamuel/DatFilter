// Shared helper for table-shaped sources (CSV, Excel, JSON lists, HTML tables).

import { config } from '../config.js';

/** Joins the keys of nested data into one column header: "contact › email". */
export const PATH_SEPARATOR = ' › ';

function cellToString(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  return String(value).replace(/\s+/g, ' ').trim();
}

/**
 * Clean a 2-D array of cells: everything becomes a trimmed string, empty rows
 * and trailing empty columns go away, and the original row numbers are kept
 * so records can say "row 12" like the spreadsheet does.
 *
 * @param {unknown[][]} grid
 * @param {object} [options]
 * @param {number} [options.firstRowNumber=1] number of the grid's first row
 * @param {string} [options.unit='row'] "row" or "item"
 * @param {boolean} [options.hasHeader] set when the first row is known to be the header
 */
export function normalizeGrid(grid, { firstRowNumber = 1, unit = 'row', hasHeader } = {}) {
  const rows = [];
  const rowNumbers = [];
  grid.forEach((row, i) => {
    const cells = (Array.isArray(row) ? row : [row]).map(cellToString);
    if (cells.some(Boolean)) {
      rows.push(cells);
      rowNumbers.push(firstRowNumber + i);
    }
  });

  let width = 0;
  for (const cells of rows) {
    for (let c = cells.length - 1; c >= width; c -= 1) {
      if (cells[c]) {
        width = c + 1;
        break;
      }
    }
  }
  for (let r = 0; r < rows.length; r += 1) {
    rows[r] = Array.from({ length: width }, (_, c) => rows[r][c] ?? '');
  }

  const max = config.limits.maxTableRows;
  const truncated = rows.length > max;
  return {
    table: {
      rows: truncated ? rows.slice(0, max) : rows,
      rowNumbers: truncated ? rowNumbers.slice(0, max) : rowNumbers,
      unit,
      hasHeader,
    },
    note: truncated ? `Only the first ${max.toLocaleString('en')} rows were read.` : undefined,
  };
}
