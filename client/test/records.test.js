import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  FOUND_IN,
  cellText,
  dropIndex,
  mergeDuplicates,
  moveKey,
  namesFit,
  searchIndex,
  searchRows,
  sortRows,
  splitByRequired,
  toRows,
} from '../src/utils/records.js';

let count = 0;
/**
 * A row as the pipeline sees it. A plain value becomes a high-confidence cell;
 * pass an object ({ value, confidence }) for anything else.
 */
function row(values, { source = 'a.csv', location = null } = {}) {
  count += 1;
  const cells = Object.entries(values).map(([key, v]) => [
    key,
    v !== null && typeof v === 'object' ? { method: 'label', snippet: '', ...v } : { value: v, confidence: 'high', method: 'column', snippet: '' },
  ]);
  const [record] = toRows([{ id: `r${count}`, documentId: 'd1', sourceName: source, location: location ?? `row ${count}`, values: Object.fromEntries(cells) }]);
  return record;
}
const namesOf = (rows) => rows.map((r) => r.values.fullName?.value ?? '(no name)');
const column = (key, type = 'text') => ({ key, label: key, type });

describe('toRows', () => {
  test('each row remembers where it was found', () => {
    const [r] = toRows([{ id: 'd2-r1', documentId: 'd2', sourceName: 'staff.csv', location: 'row 4', values: {} }]);
    assert.deepEqual(r, { id: 'd2-r1', values: {}, sources: [{ documentId: 'd2', sourceName: 'staff.csv', location: 'row 4' }] });
  });

  test('"Found in" lists every place, and a field cell reads its value', () => {
    const merged = { ...row({ fullName: 'Ada Obi', age: 32 }), sources: [{ sourceName: 'a.csv', location: 'row 2' }, { sourceName: 'cv.pdf', location: '' }] };
    assert.equal(cellText(merged, FOUND_IN), 'a.csv · row 2; cv.pdf');
    assert.equal(cellText(merged, column('age', 'number')), '32');
    assert.equal(cellText(merged, column('email')), '');
  });
});

describe('namesFit', () => {
  test('the same words in any order, extra middle names, and initials fit', () => {
    assert.ok(namesFit('Obi Ada', 'Ada Obi'));
    assert.ok(namesFit('Ada Obi', 'Ada Ngozi Obi'));
    assert.ok(namesFit('A. Obi', 'Ada Obi'));
    assert.ok(namesFit('Adébáyọ̀ Ọlá', 'adebayo ola'));
    assert.ok(namesFit('', 'Ada Obi'), 'a missing name fits anything');
  });

  test('different people do not fit, even with the same surname', () => {
    assert.equal(namesFit('Ada Obi', 'Ngozi Obi'), false);
    assert.equal(namesFit('Ada Obi', 'Ada Okafor'), false);
  });
});

describe('mergeDuplicates', () => {
  test('the same email in another case merges; the most confident value wins', () => {
    const a = row({ fullName: 'Ada Obi', email: 'ADA@example.com', age: { value: 31, confidence: 'low', method: 'derived' } }, { source: 'a.csv', location: 'row 2' });
    const b = row({ fullName: 'Ada Obi', email: 'ada@example.com', age: 32, phone: '08031234567' }, { source: 'cv.pdf', location: 'lines 3–9' });
    const c = row({ fullName: 'Bola Ade', email: 'bola@example.com' });

    const { rows, merged } = mergeDuplicates([a, b, c]);
    assert.equal(merged, 1);
    assert.deepEqual(namesOf(rows), ['Ada Obi', 'Bola Ade']);
    const ada = rows[0];
    assert.equal(ada.id, a.id, 'the merged row keeps the first id');
    assert.equal(ada.values.age.value, 32, 'high confidence beats low');
    assert.deepEqual(ada.values.age.alternatives, ['31'], 'the other value is kept for the hover text');
    assert.equal(ada.values.email.value, 'ADA@example.com', 'a tie keeps the first found');
    assert.equal(ada.values.email.alternatives, undefined, 'the same email in another case is not a different value');
    assert.equal(ada.values.phone.value, '08031234567', 'fields found only once are kept');
    assert.deepEqual(ada.sources.map((s) => s.sourceName), ['a.csv', 'cv.pdf']);
    assert.equal(rows[1], c, 'a row without duplicates is passed on untouched');
  });

  test('phone numbers match on their last 10 digits (+234… = 0…)', () => {
    const { rows } = mergeDuplicates([row({ fullName: 'Ada Obi', phone: '+2348031234567' }), row({ fullName: 'Ada Obi', phone: '0803 123 4567' })]);
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].values.phone.alternatives, ['0803 123 4567']);
  });

  test('a shared phone number with clashing names stays two people (a family phone)', () => {
    const { rows, merged } = mergeDuplicates([row({ fullName: 'Ada Obi', phone: '08031234567' }), row({ fullName: 'Ngozi Obi', phone: '08031234567' })]);
    assert.equal(merged, 0);
    assert.deepEqual(namesOf(rows), ['Ada Obi', 'Ngozi Obi']);
  });

  test('a record without a name cannot chain two different people together', () => {
    const rows = [
      row({ fullName: 'Ada Obi', phone: '08031234567' }),
      row({ phone: '08031234567', email: 'family@example.com' }),
      row({ fullName: 'Ngozi Obi', email: 'family@example.com' }),
    ];
    const result = mergeDuplicates(rows);
    assert.deepEqual(namesOf(result.rows), ['Ada Obi', 'Ngozi Obi']);
    assert.equal(result.rows[0].sources.length, 2, 'the nameless record joins Ada, who came first');
  });

  test('a record can join two groups whose names fit', () => {
    const rows = [
      row({ fullName: 'Ada Obi', email: 'ada@example.com' }, { source: 'one.csv' }),
      row({ fullName: 'A. Obi', phone: '08031234567' }, { source: 'two.csv' }),
      row({ fullName: 'Ada Obi', email: 'ada@example.com', phone: '08031234567' }, { source: 'three.pdf' }),
    ];
    const { rows: merged } = mergeDuplicates(rows);
    assert.equal(merged.length, 1);
    assert.deepEqual(merged[0].sources.map((s) => s.sourceName), ['one.csv', 'two.csv', 'three.pdf']);
  });

  test('without an email or phone, people are never merged, even with the same name', () => {
    const { rows } = mergeDuplicates([row({ fullName: 'Ada Obi', age: 30 }), row({ fullName: 'Ada Obi', age: 30 })]);
    assert.equal(rows.length, 2);
  });

  test('people keep the order they were first found in', () => {
    const { rows } = mergeDuplicates([
      row({ fullName: 'Bola Ade', email: 'bola@example.com' }),
      row({ fullName: 'Ada Obi', email: 'ada@example.com' }),
      row({ fullName: 'Bola Ade', email: 'bola@example.com' }),
    ]);
    assert.deepEqual(namesOf(rows), ['Bola Ade', 'Ada Obi']);
  });
});

describe('splitByRequired', () => {
  test('rows missing a ★ field are set aside', () => {
    const ada = row({ fullName: 'Ada Obi', email: 'ada@example.com' });
    const bola = row({ fullName: 'Bola Ade', email: '' });
    const chidi = row({ fullName: 'Chidi Eze' });
    assert.deepEqual(splitByRequired([ada, bola, chidi], ['email']), { complete: [ada], incomplete: [bola, chidi] });
  });

  test('with nothing required, every row is complete', () => {
    const rows = [row({ fullName: 'Ada Obi' })];
    assert.equal(splitByRequired(rows, []).complete, rows);
  });
});

describe('searchRows', () => {
  const ada = row({ fullName: 'Adébáyọ̀ Ọlá', email: 'ade@example.com' }, { source: 'staff-list.csv', location: 'row 2' });
  const bola = row({ fullName: 'Bola Ade', email: 'bola@example.com' }, { source: 'cv.pdf', location: 'lines 1–8' });
  const rows = [ada, bola];
  const columns = [column('fullName'), column('email'), FOUND_IN];
  const index = searchIndex(rows, columns);

  test('case and accents are ignored', () => {
    assert.deepEqual(searchRows(rows, 'ADEBAYO', index), [ada]);
    assert.deepEqual(searchRows(rows, 'adébáyọ̀', index), [ada], 'accents typed in the search are ignored too');
  });

  test('every word must appear, in any column', () => {
    assert.deepEqual(searchRows(rows, 'bola example', index), [bola]);
    assert.deepEqual(searchRows(rows, 'adebayo bola', index), []);
  });

  test('"Found in" is searched when it is shown', () => {
    assert.deepEqual(searchRows(rows, 'cv.pdf', index), [bola]);
  });

  test('only the columns shown are searched', () => {
    const namesOnly = searchIndex(rows, [column('fullName')]);
    assert.deepEqual(searchRows(rows, 'example', namesOnly), []);
  });

  test('an empty search returns the rows as they are', () => {
    assert.equal(searchRows(rows, '   ', index), rows);
  });
});

describe('sortRows', () => {
  const ages = [100, 9, '', 10].map((age) => row({ fullName: `Age ${age}`, age }));
  const ageColumn = [column('age', 'number')];
  const agesOf = (rows) => rows.map((r) => r.values.age.value);

  test('numbers sort as numbers, and empty cells go last in both directions', () => {
    assert.deepEqual(agesOf(sortRows(ages, { key: 'age', dir: 'asc' }, ageColumn)), [9, 10, 100, '']);
    assert.deepEqual(agesOf(sortRows(ages, { key: 'age', dir: 'desc' }, ageColumn)), [100, 10, 9, '']);
  });

  test('text ignores case and reads numbers inside it ("row 9" before "row 10")', () => {
    const rows = [row({ fullName: 'bola' }, { location: 'row 10' }), row({ fullName: 'Ada' }, { location: 'row 9' }), row({ fullName: 'chidi' }, { location: 'row 11' })];
    assert.deepEqual(namesOf(sortRows(rows, { key: 'fullName', dir: 'asc' }, [column('fullName')])), ['Ada', 'bola', 'chidi']);
    assert.deepEqual(namesOf(sortRows(rows, { key: FOUND_IN.key, dir: 'asc' }, [FOUND_IN])), ['Ada', 'bola', 'chidi']);
  });

  test('dates sort from the earliest', () => {
    const rows = [row({ dateOfBirth: '1990-03-12' }), row({ dateOfBirth: '1985-11-02' }), row({ dateOfBirth: '1990-01-30' })];
    const sorted = sortRows(rows, { key: 'dateOfBirth', dir: 'asc' }, [column('dateOfBirth', 'date')]);
    assert.deepEqual(sorted.map((r) => r.values.dateOfBirth.value), ['1985-11-02', '1990-01-30', '1990-03-12']);
  });

  test('rows that compare equal keep their order', () => {
    const rows = ['first', 'second', 'third'].map((tag) => row({ fullName: 'Same Name', email: `${tag}@example.com` }));
    const sorted = sortRows(rows, { key: 'fullName', dir: 'desc' }, [column('fullName')]);
    assert.deepEqual(sorted, rows);
  });

  test('no sort, or a column that is not shown, leaves the order alone', () => {
    assert.equal(sortRows(ages, null, ageColumn), ages);
    assert.equal(sortRows(ages, { key: 'email', dir: 'asc' }, ageColumn), ages);
  });
});

describe('moveKey', () => {
  const keys = ['fullName', 'email', 'phone', 'age'];

  test('moves a key to a new position', () => {
    assert.deepEqual(moveKey(keys, 'age', 0), ['age', 'fullName', 'email', 'phone']);
    assert.deepEqual(moveKey(keys, 'fullName', 2), ['email', 'phone', 'fullName', 'age']);
    assert.deepEqual(keys, ['fullName', 'email', 'phone', 'age'], 'the original list is not changed');
  });

  test('positions past either end are clamped, and an unknown key changes nothing', () => {
    assert.deepEqual(moveKey(keys, 'email', 99), ['fullName', 'phone', 'age', 'email']);
    assert.deepEqual(moveKey(keys, 'email', -3), ['email', 'fullName', 'phone', 'age']);
    assert.equal(moveKey(keys, 'gender', 1), keys);
  });
});

describe('dropIndex', () => {
  const keys = ['fullName', 'email', 'phone', 'age'];
  /** The column order after dropping `key` on one half of `target`'s heading. */
  const drop = (key, target, side) => moveKey(keys, key, dropIndex(keys, key, target, side));

  test('a column lands on the side of the heading it was dropped on', () => {
    assert.deepEqual(drop('age', 'fullName', 'before'), ['age', 'fullName', 'email', 'phone']);
    assert.deepEqual(drop('age', 'fullName', 'after'), ['fullName', 'age', 'email', 'phone']);
    assert.deepEqual(drop('fullName', 'phone', 'after'), ['email', 'phone', 'fullName', 'age']);
    assert.deepEqual(drop('fullName', 'phone', 'before'), ['email', 'fullName', 'phone', 'age']);
  });

  test('dropped on itself or beside where it already is, nothing moves', () => {
    for (const side of ['before', 'after']) assert.deepEqual(drop('email', 'email', side), keys);
    assert.deepEqual(drop('email', 'fullName', 'after'), keys);
    assert.deepEqual(drop('email', 'phone', 'before'), keys);
  });

  test('dropped on "Found in", it becomes the last field ("Found in" stays last)', () => {
    assert.deepEqual(drop('fullName', FOUND_IN.key, 'before'), ['email', 'phone', 'age', 'fullName']);
    assert.deepEqual(drop('age', FOUND_IN.key, 'before'), keys);
  });
});
