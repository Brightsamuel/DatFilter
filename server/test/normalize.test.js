import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cleanValue, isLikelyPhone, isRoleEmail, normalizeAge, normalizeChoice, normalizeDateOfBirth, normalizeEmail,
  normalizeName, normalizePhone, normalizeText, wordsToNumber,
} from '../src/lib/normalize.js';

describe('cleanValue', () => {
  it('treats unfilled form lines and placeholders as empty', () => {
    assert.equal(cleanValue('__________'), '');
    assert.equal(cleanValue(' N/A '), '');
    assert.equal(cleanValue('nil'), '');
    assert.equal(cleanValue(': John Doe ,'), 'John Doe');
  });
});

describe('normalizeName', () => {
  it('drops titles and fixes capitals', () => {
    assert.equal(normalizeName('MR. CHINEDU OKAFOR'), 'Chinedu Okafor');
    assert.equal(normalizeName('Engr Tunde Bakare'), 'Tunde Bakare');
    assert.equal(normalizeName("mary o'neil"), "Mary O'Neil");
    assert.equal(normalizeName('Ada Obi PhD'), 'Ada Obi');
  });

  it('reorders "Surname, Other Names"', () => {
    assert.equal(normalizeName('OKAFOR, Chinedu John'), 'Chinedu John Okafor');
    assert.equal(normalizeName('John Doe, Lagos'), 'John Doe');
  });

  it('rejects things that are not names', () => {
    assert.equal(normalizeName('john@example.com'), null);
    assert.equal(normalizeName('12 Unity Road'), null);
    assert.equal(normalizeName('A'), null);
  });
});

describe('normalizeEmail', () => {
  it('finds and lowercases the address', () => {
    assert.equal(normalizeEmail('Mailto:John.Doe@Example.COM'), 'john.doe@example.com');
    assert.equal(normalizeEmail('john [at] example [dot] com'), 'john@example.com');
    assert.equal(normalizeEmail('not an email'), null);
  });
});

describe('normalizePhone', () => {
  it('keeps digits and a leading +', () => {
    assert.equal(normalizePhone('+234 (0) 803-123-4567'), '+2348031234567');
    assert.equal(normalizePhone('0803 123 4567, 0805 765 4321'), '08031234567');
    assert.equal(normalizePhone('(555) 123-4567'), '5551234567');
  });

  it('rejects dates and wrong lengths', () => {
    assert.equal(normalizePhone('12/03/1990'), null);
    assert.equal(normalizePhone('12345'), null);
    assert.equal(normalizePhone('1234567890123456'), null);
  });

  it('only trusts unlabelled numbers that look like phone numbers', () => {
    assert.equal(isLikelyPhone('08031234567'), true);
    assert.equal(isLikelyPhone('+2348031234567'), true);
    assert.equal(isLikelyPhone('20152020'), false);
  });
});

describe('normalizeAge', () => {
  it('reads numbers and words', () => {
    assert.equal(normalizeAge('32'), 32);
    assert.equal(normalizeAge('32 yrs'), 32);
    assert.equal(normalizeAge('Thirty-two years'), 32);
    assert.equal(normalizeAge(41), 41);
    assert.equal(wordsToNumber('one hundred and two'), 102);
  });

  it('rejects years and nonsense', () => {
    assert.equal(normalizeAge('1990'), null);
    assert.equal(normalizeAge('130'), null);
    assert.equal(normalizeAge('young'), null);
  });
});

describe('normalizeDateOfBirth', () => {
  it('finds a date inside extra text', () => {
    assert.equal(normalizeDateOfBirth('12/03/1990 (36 years)', { today: new Date(2026, 11, 3) }), '1990-03-12');
  });
});

describe('normalizeChoice', () => {
  const gender = normalizeChoice({ male: 'Male', m: 'Male', female: 'Female', f: 'Female' });

  it('maps known words to one spelling', () => {
    assert.equal(gender('M'), 'Male');
    assert.equal(gender('FEMALE (F)'), 'Female');
    assert.equal(gender('Non-binary'), 'Non-binary');
    assert.equal(gender('NON-BINARY'), 'Non-Binary');
  });

  it('refuses unfilled options such as "Male / Female"', () => {
    assert.equal(gender('Male / Female'), null);
  });

  it('refuses phone numbers and emails that landed in the wrong column', () => {
    assert.equal(gender('0800 555 0116'), null);
    assert.equal(gender('ada@example.com'), null);
  });
});

describe('normalizeText', () => {
  it('with words: true, refuses values that are numbers or emails', () => {
    assert.equal(normalizeText('0800 555 0116', { words: true }), null);
    assert.equal(normalizeText('see ada@example.com', { words: true }), null);
    assert.equal(normalizeText('brother-in-law', { words: true, fixCaps: true }), 'Brother-In-Law');
    assert.equal(normalizeText('Grade 12 Teacher', { words: true }), 'Grade 12 Teacher');
  });
});

describe('isRoleEmail', () => {
  it('tells organisation mailboxes from personal ones', () => {
    for (const email of ['info@example.com', 'No-Reply@example.com', 'customer.service@example.com', 'hr@example.com']) {
      assert.equal(isRoleEmail(email), true, email);
    }
    for (const email of ['ada.obi@example.com', 'informatics.dept.head@example.com', 'hrothgar@example.com']) {
      assert.equal(isRoleEmail(email), false, email);
    }
  });
});
