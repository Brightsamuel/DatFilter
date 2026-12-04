import readExcelFile from 'read-excel-file/node';
import { failedDocument, tableDocument } from './documents.js';
import { normalizeGrid } from './tables.js';

/** Excel workbooks: every sheet with data becomes its own table. */
export default {
  id: 'excel',
  label: 'Excel (.xlsx)',
  extensions: ['.xlsx', '.xlsm', '.xls', '.ods'],
  mimeTypes: [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel.sheet.macroenabled.12',
  ],

  // An .xlsx file is a zip archive (it starts with "PK") holding xl/workbook.xml.
  sniff: (buffer) => buffer.toString('latin1', 0, 4) === 'PK\x03\x04' && buffer.includes('xl/workbook.xml'),

  async read(input) {
    if (input.ext === '.xls' || input.ext === '.ods') {
      return [
        failedDocument(
          input.name,
          input.ext.slice(1),
          'unsupported',
          'Old Excel (.xls) and OpenDocument (.ods) files can’t be read. Save the file as .xlsx or .csv and add it again.',
        ),
      ];
    }

    // parseNumber keeps numbers as written, so long phone numbers don't turn into 2.348e+12.
    const sheets = await readExcelFile(input.buffer, { parseNumber: (s) => s });
    const documents = [];
    for (const { sheet, data } of sheets) {
      const { table, note } = normalizeGrid(data);
      if (!table.rows.length) continue;
      const name = sheets.length > 1 ? `${input.name} › ${sheet}` : input.name;
      documents.push(tableDocument(name, table, 'xlsx', { sheet, ...(note ? { note } : {}) }));
    }
    if (!documents.length) return [failedDocument(input.name, 'xlsx', 'empty', 'The workbook has no data.')];
    return documents;
  },
};
