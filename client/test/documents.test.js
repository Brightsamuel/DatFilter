import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  changesSinceRun,
  documentStatus,
  documentTallies,
  foundNoOne,
  hasProblem,
  listNames,
  readAs,
  runSummary,
  setupSize,
  webLink,
} from '../src/utils/documents.js';

const doc = (status, extra = {}) => ({ id: 'd1', name: 'a.csv', kind: 'table', status, recordCount: 0, url: null, ...extra });

describe('documents', () => {
  test('each status gets a badge', () => {
    assert.deepEqual(documentStatus(doc('ok', { recordCount: 3 })), { label: 'Read', tone: 'ok' });
    assert.deepEqual(documentStatus(doc('ok')), { label: 'Nothing found', tone: 'muted' });
    assert.deepEqual(documentStatus(doc('empty')), { label: 'Nothing found', tone: 'muted' });
    assert.deepEqual(documentStatus(doc('unsupported')), { label: 'Can’t read', tone: 'warning' });
    assert.deepEqual(documentStatus(doc('needs-ai')), { label: 'Needs AI', tone: 'info' });
    assert.deepEqual(documentStatus(doc('needs-browser')), { label: 'Needs browser', tone: 'info' });
    assert.deepEqual(documentStatus(doc('declined')), { label: 'AI declined', tone: 'warning' });
    assert.deepEqual(documentStatus(doc('error')), { label: 'Error', tone: 'error' });
    assert.deepEqual(documentStatus(doc('something new')), { label: 'Error', tone: 'error' });
  });

  test('problems, and documents read with no one in them', () => {
    assert.equal(hasProblem(doc('ok')), false);
    assert.equal(hasProblem(doc('empty')), false);
    assert.equal(hasProblem(doc('needs-ai')), true);
    assert.equal(hasProblem(doc('needs-browser')), true);
    assert.equal(hasProblem(doc('declined')), true);
    assert.equal(hasProblem(doc('error')), true);
    assert.equal(foundNoOne(doc('ok')), true);
    assert.equal(foundNoOne(doc('ok', { recordCount: 1 })), false);
    assert.equal(foundNoOne(doc('empty')), false); // nothing was read, so there is nothing to preview
  });

  test('how it was read', () => {
    assert.equal(readAs(doc('ok', { kind: 'table' })), 'a table');
    assert.equal(readAs(doc('ok', { kind: 'text' })), 'text');
    assert.equal(readAs(doc('needs-ai', { kind: 'visual' })), 'an image or scan');
    assert.equal(readAs(doc('error', { kind: 'none' })), '');
    assert.equal(readAs(doc('needs-browser', { kind: 'text' })), ''); // its text didn't come with it
  });

  test('only http and https addresses become links', () => {
    assert.equal(webLink(doc('ok', { url: 'https://example.com/team' })), 'https://example.com/team');
    assert.equal(webLink(doc('error', { url: 'HTTP://example.com' })), 'HTTP://example.com');
    assert.equal(webLink(doc('error', { url: 'javascript:alert(1)' })), null);
    assert.equal(webLink(doc('ok')), null);
  });

  test('the summary and the tallies', () => {
    assert.equal(runSummary({ records: [{}], documents: [{}, {}] }), 'Found 1 person in 2 documents');
    const documents = [
      doc('ok', { recordCount: 2 }),
      doc('ok'),
      doc('empty'),
      doc('needs-ai'),
      doc('needs-browser'),
      doc('needs-browser'),
      doc('error'),
      doc('error'),
      doc('unsupported'),
      doc('declined'),
    ];
    assert.deepEqual(documentTallies(documents), [
      { key: 'muted', tone: 'muted', text: '2 with nothing found' },
      { key: 'needs-ai', tone: 'info', text: '1 needs AI' },
      { key: 'needs-browser', tone: 'info', text: '2 need the browser' },
      { key: 'warning', tone: 'warning', text: '2 can’t be read' },
      { key: 'error', tone: 'error', text: '2 errors' },
    ]);
    assert.deepEqual(documentTallies([doc('ok', { recordCount: 1 })]), []);
  });

  test('what setting up the browser engine downloads, in words', () => {
    assert.deepEqual(setupSize({ downloadMB: 13, browserDownload: false }), { text: 'about 13 MB', short: '13 MB' });
    assert.deepEqual(setupSize({ downloadMB: 13, browserDownload: true }), {
      text: 'about 13 MB, plus a browser of over 100 MB',
      short: 'over 113 MB',
    });
    assert.deepEqual(setupSize({ downloadMB: 0, browserDownload: true }), { text: 'a browser of over 100 MB', short: 'over 100 MB' });
    assert.deepEqual(setupSize({ downloadMB: 0, browserDownload: false }), { text: '', short: '' });
  });
});

describe('changes since a run', () => {
  const field = (key, label) => ({ key, label });
  const matric = { key: 'custom_matric', label: 'Matric number', keywords: ['matric no'], pattern: '', description: '' };
  const options = { mode: 'rules', recordMode: 'auto', dateOrder: 'DMY' };
  const used = { fields: ['fullName', 'email', 'custom_matric'], customFields: [matric], options };
  const selected = [field('fullName', 'Full name'), field('email', 'Email'), field('custom_matric', 'Matric number')];

  test('nothing changed', () => {
    assert.deepEqual(changesSinceRun(used, { fields: selected, customFields: [matric], options: { ...options } }), []);
  });

  test('unticking a field or reordering columns is not a change', () => {
    const now = { fields: [selected[1], selected[0]], customFields: [matric], options };
    assert.deepEqual(changesSinceRun(used, now), []);
  });

  test('fields selected after the run', () => {
    const one = changesSinceRun(used, { fields: [...selected, field('gender', 'Gender')], customFields: [matric], options });
    assert.deepEqual(one, ['Gender was selected after this run, so its column is empty.']);
    const two = changesSinceRun(used, {
      fields: [...selected, field('gender', 'Gender'), field('phone', 'Phone')],
      customFields: [matric],
      options,
    });
    assert.deepEqual(two, ['Gender and Phone were selected after this run, so their columns are empty.']);
  });

  test('long lists are cut short', () => {
    assert.equal(listNames(['A', 'B', 'C']), 'A, B and C');
    assert.equal(listNames(['A', 'B', 'C', 'D', 'E']), 'A, B and 3 more');
  });

  test('an edited custom field counts only while it is selected', () => {
    const edited = { ...matric, keywords: ['matric no', 'reg no'] };
    assert.deepEqual(changesSinceRun(used, { fields: selected, customFields: [edited], options }), [
      'Matric number was edited after this run.',
    ]);
    assert.deepEqual(changesSinceRun(used, { fields: selected.slice(0, 2), customFields: [edited], options }), []);
  });

  test('a custom field added after the run is new, not edited', () => {
    const shoe = { key: 'custom_shoe', label: 'Shoe size', keywords: [], pattern: '', description: '' };
    assert.deepEqual(
      changesSinceRun(used, { fields: [...selected, field('custom_shoe', 'Shoe size')], customFields: [matric, shoe], options }),
      ['Shoe size was selected after this run, so its column is empty.'],
    );
  });

  test('changed options', () => {
    const now = { fields: selected, customFields: [matric], options: { ...options, dateOrder: 'MDY' } };
    assert.deepEqual(changesSinceRun(used, now), ['The date order was changed after this run.']);
    now.options = { mode: 'ai', recordMode: 'single', dateOrder: 'DMY' };
    assert.deepEqual(changesSinceRun(used, now), ['The method and people per document were changed after this run.']);
  });

  test('several kinds of change, one sentence each', () => {
    const now = {
      fields: [...selected, field('gender', 'Gender')],
      customFields: [{ ...matric, label: 'Matric no.' }],
      options: { ...options, recordMode: 'single' },
    };
    assert.deepEqual(changesSinceRun(used, now), [
      'Gender was selected after this run, so its column is empty.',
      'Matric no. was edited after this run.',
      'People per document was changed after this run.',
    ]);
  });
});
