import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ageOn, isPlausibleBirthDate, parseDate } from '../src/lib/dates.js';

const today = new Date(2026, 11, 3);
const iso = (input, options = {}) => parseDate(input, { today, ...options })?.iso ?? null;

describe('parseDate', () => {
  it('reads ISO dates, with or without a time', () => {
    assert.equal(iso('1990-03-12'), '1990-03-12');
    assert.equal(iso('1990/3/2'), '1990-03-02');
    assert.equal(iso('1990-03-12T00:00:00Z'), '1990-03-12');
  });

  it('uses the date order only when the date is ambiguous', () => {
    assert.equal(iso('03/04/1990'), '1990-04-03');
    assert.equal(iso('03/04/1990', { dateOrder: 'MDY' }), '1990-03-04');
    assert.equal(iso('25/12/1990', { dateOrder: 'MDY' }), '1990-12-25');
    assert.equal(iso('12/25/1990'), '1990-12-25');
  });

  it('accepts dots, dashes, spaces and two-digit years', () => {
    assert.equal(iso('12.03.1990'), '1990-03-12');
    assert.equal(iso('12-03-90'), '1990-03-12');
    assert.equal(iso('01 02 05'), '2005-02-01');
  });

  it('reads month names in common orders', () => {
    assert.equal(iso('12 March 1990'), '1990-03-12');
    assert.equal(iso('12th of March, 1990'), '1990-03-12');
    assert.equal(iso('March 12, 1990'), '1990-03-12');
    assert.equal(iso('Sept. 1st 1985'), '1985-09-01');
    assert.equal(iso('12-Mar-1990'), '1990-03-12');
    assert.equal(iso('Monday, 12 March 1990'), '1990-03-12');
  });

  it('rejects impossible or partial dates', () => {
    assert.equal(iso('31/02/1990'), null);
    assert.equal(iso('March 1990'), null);
    assert.equal(iso('hello'), null);
    assert.equal(iso('13/13/1990'), null);
  });

  it('reads Date objects (Excel cells)', () => {
    assert.equal(iso(new Date(Date.UTC(1995, 0, 31))), '1995-01-31');
  });
});

describe('ageOn and isPlausibleBirthDate', () => {
  it('counts whole years', () => {
    assert.equal(ageOn('1990-03-12', today), 36);
    assert.equal(ageOn('1990-12-03', today), 36);
    assert.equal(ageOn('1990-12-04', today), 35);
  });

  it('only accepts birth dates between 1900 and today', () => {
    assert.equal(isPlausibleBirthDate(parseDate('1899-12-31'), today), false);
    assert.equal(isPlausibleBirthDate(parseDate('2027-01-01'), today), false);
    assert.equal(isPlausibleBirthDate(parseDate('2000-01-01'), today), true);
  });
});
