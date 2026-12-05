import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
// fflate comes with write-excel-file: it unzips the workbook so the test can look inside.
import { strFromU8, unzipSync } from 'fflate';
import readExcelFile from 'read-excel-file/node';
import { FOUND_IN, toRows } from '../src/utils/records.js';
import { exportFileName, guardFormula, toCSV, toHTMLTable, toJSON, toTSV, toXlsx } from '../src/utils/exporters.js';

let count = 0;
/** A row as the results store has it: plain values become high-confidence cells. */
function row(values, { source = 'a.csv' } = {}) {
  count += 1;
  const cells = Object.entries(values).map(([key, value]) => [key, { value, confidence: 'high', method: 'column', snippet: '' }]);
  const [record] = toRows([{ id: `r${count}`, documentId: 'd1', sourceName: source, location: `row ${count}`, values: Object.fromEntries(cells) }]);
  return record;
}

const NAME = { key: 'fullName', label: 'Full name', type: 'text' };
const PHONE = { key: 'phone', label: 'Phone', type: 'text' };
const AGE = { key: 'age', label: 'Age', type: 'number' };
const BORN = { key: 'dateOfBirth', label: 'Date of birth', type: 'date' };
const NOTE = { key: 'custom_note', label: 'Note', type: 'text' };

describe('guardFormula', () => {
  test('text a spreadsheet would run as a formula gets a leading quote', () => {
    for (const text of ['=SUM(A1:A9)', '+cmd', '-2+3', '@SUM(A1)', '\tx', '\rx']) assert.equal(guardFormula(text), `'${text}`);
  });

  test('plain numbers and ordinary text are left alone', () => {
    for (const text of ['+2348031234567', '08031234567', '-5', '+1.5', 'Ada Obi', 'a=b', '']) assert.equal(guardFormula(text), text);
  });
});

describe('toCSV', () => {
  test('byte-order mark, headings in column order, Windows line endings', () => {
    const csv = toCSV([row({ fullName: 'Ada Obi', age: 34 })], [AGE, NAME]);
    assert.equal(csv, '﻿Age,Full name\r\n34,Ada Obi\r\n');
  });

  test('commas, quotes and line breaks are quoted; quotes inside are doubled', () => {
    const csv = toCSV([row({ fullName: 'Obi, Ada', custom_note: 'says "hi"\nthen left' })], [NAME, NOTE]);
    assert.equal(csv.split('\r\n')[1], '"Obi, Ada","says ""hi""\nthen left"');
  });

  test('the formula guard applies, phone numbers stay as they are, and a missing value is empty', () => {
    const csv = toCSV(
      [row({ fullName: '=HYPERLINK("http://x")', phone: '+2348031234567' }), row({ phone: '08031234567' })],
      [NAME, PHONE],
    );
    assert.deepEqual(csv.slice(1).split('\r\n'), ['Full name,Phone', `"'=HYPERLINK(""http://x"")",+2348031234567`, ',08031234567', '']);
  });

  test('"Found in" lists every place', () => {
    const merged = { ...row({ fullName: 'Ada' }), sources: [{ sourceName: 'a.csv', location: 'row 2' }, { sourceName: 'b.pdf', location: null }] };
    assert.equal(toCSV([merged], [FOUND_IN]).split('\r\n')[1], 'a.csv · row 2; b.pdf');
  });
});

describe('toJSON', () => {
  test('one object per person, keyed by field key in column order, values keep their type', () => {
    const people = JSON.parse(toJSON([row({ fullName: 'Ada Obi', age: 34 }, { source: 'staff.csv' })], [AGE, NAME, PHONE, FOUND_IN]));
    assert.equal(people.length, 1);
    assert.deepEqual(Object.keys(people[0]), ['age', 'fullName', 'phone', 'foundIn']);
    assert.equal(people[0].age, 34);
    assert.equal(people[0].phone, null);
    assert.deepEqual(people[0].foundIn, [`staff.csv · row ${count}`]);
  });
});

describe('copying', () => {
  test('text: tabs between cells, a line per row, tabs and line breaks inside a value become spaces', () => {
    const text = toTSV([row({ fullName: 'Ada\tObi', custom_note: 'one\r\ntwo' }), row({ fullName: '=1+1' })], [NAME, NOTE]);
    assert.equal(text, "Full name\tNote\r\nAda Obi\tone two\r\n'=1+1\t");
  });

  test('HTML: escaped, text cells marked as text for Excel, numbers and dates not', () => {
    const html = toHTMLTable([row({ fullName: '<b>Ada</b> & "Co"', phone: '08031234567', age: 34, dateOfBirth: '1990-03-12' })], [NAME, PHONE, AGE, BORN]);
    assert.equal(
      html,
      '<table><thead><tr><th>Full name</th><th>Phone</th><th>Age</th><th>Date of birth</th></tr></thead><tbody><tr>' +
        '<td style="mso-number-format:\\@">&lt;b&gt;Ada&lt;/b&gt; &amp; &quot;Co&quot;</td>' +
        '<td style="mso-number-format:\\@">08031234567</td><td>34</td><td>1990-03-12</td></tr></tbody></table>',
    );
  });

  test('HTML: the formula guard applies', () => {
    assert.match(toHTMLTable([row({ fullName: '@SUM(A1)' })], [NAME]), /<td [^>]*>'@SUM\(A1\)<\/td>/);
  });
});

describe('toXlsx, written and read back', () => {
  const rows = [
    row({ fullName: 'Ada Obi', phone: '08031234567', age: 34, dateOfBirth: '1990-03-12', custom_note: '=1+1' }),
    row({ fullName: 'Bayo Ade', phone: '+2348031234567' }),
  ];
  const columns = [PHONE, NAME, AGE, BORN, NOTE];
  const workbook = toXlsx(rows, columns).then(async (blob) => Buffer.from(await blob.arrayBuffer()));

  test('the column order is kept, and a phone number is still text', async () => {
    const [{ sheet, data }] = await readExcelFile(await workbook);
    assert.equal(sheet, 'People');
    assert.deepEqual(data[0], ['Phone', 'Full name', 'Age', 'Date of birth', 'Note']);
    assert.equal(data[1][0], '08031234567');
    assert.equal(data[2][0], '+2348031234567');
  });

  test('Age is a number, the date is a date, formula-like text stays text, a missing value is empty', async () => {
    const [{ data }] = await readExcelFile(await workbook);
    assert.equal(data[1][2], 34);
    assert.ok(data[1][3] instanceof Date);
    assert.equal(data[1][3].toISOString(), '1990-03-12T00:00:00.000Z');
    assert.equal(data[1][4], '=1+1');
    assert.deepEqual(data[2].slice(2), [null, null, null]);
  });

  test('the heading row is bold and frozen, dates show as yyyy-mm-dd, columns fit their content', async () => {
    const files = unzipSync(new Uint8Array(await workbook));
    const styles = strFromU8(files['xl/styles.xml']);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    assert.match(styles, /<b\s*\/>/);
    assert.match(styles, /formatCode="yyyy-mm-dd"/);
    assert.match(sheet, /<pane [^>]*ySplit="1"[^>]*state="frozen"/);
    const widths = [...sheet.matchAll(/<col [^>]*width="([\d.]+)"/g)].map((m) => Number(m[1]));
    assert.equal(widths.length, columns.length);
    assert.ok(widths[0] >= '+2348031234567'.length, `phone column width ${widths[0]}`);
  });
});

test('exportFileName uses the local date', () => {
  assert.equal(exportFileName('csv', new Date(2026, 11, 5)), 'datfilter-2026-12-05.csv');
  assert.equal(exportFileName('xlsx', new Date(2027, 0, 9, 23, 59)), 'datfilter-2027-01-09.xlsx');
});
