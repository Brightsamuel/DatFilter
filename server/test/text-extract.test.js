import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractText } from './helpers.js';

describe('labelled values', () => {
  it('reads a filled-in bio-data form', async () => {
    const { people } = await extractText(`STUDENT BIO-DATA FORM

PERSONAL DETAILS
Surname: OKAFOR        Other Names: Chinedu John
Date of Birth: 12/03/1990    Sex: Male
Marital Status: Single   Religion: christian
State of Origin: Anambra/Nnewi North     Nationality: NIGERIAN
Email
chinedu.okafor@example.com
Phone No.: +234 (0) 803 123 4567
Home Address: 12 Unity Road, Enugu
Occupation: Software Engineer`);
    assert.equal(people.length, 1);
    assert.deepEqual(people[0], {
      fullName: 'Chinedu John Okafor',
      firstName: 'Chinedu John',
      lastName: 'Okafor',
      email: 'chinedu.okafor@example.com',
      phone: '+2348031234567',
      address: '12 Unity Road, Enugu',
      age: 36,
      dateOfBirth: '1990-03-12',
      gender: 'Male',
      maritalStatus: 'Single',
      nationality: 'Nigerian',
      stateOfOrigin: 'Anambra',
      religion: 'Christianity',
      occupation: 'Software Engineer',
    });
  });

  it('splits several labels on one line, even with single spaces', async () => {
    const { people } = await extractText('Name: Ada Obi Age: 29 Email: ada@example.com');
    assert.deepEqual(people, [{ fullName: 'Ada Obi', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', age: 29 }]);
  });

  it('accepts other separators and a value on the next line', async () => {
    const { people } = await extractText('Full Name - Bola Ahmed\nE-mail Address\nbola@example.com\nD.O.B...........1 Jan 2000', {
      fields: ['fullName', 'email', 'dateOfBirth'],
    });
    assert.deepEqual(people, [{ fullName: 'Bola Ahmed', email: 'bola@example.com', dateOfBirth: '2000-01-01' }]);
  });

  it("ignores labels about other people and other things (Father's Name, Company Address)", async () => {
    const { people } = await extractText(
      "Name: Kemi Ade\nFather's Name: Tunde Ade\nCompany Address: 1 Marina, Lagos\nAddress: 4 Ring Road, Ibadan\nAlternative Phone: 0809 000 0000\nPhone: 0803 000 1111",
      { fields: ['fullName', 'address', 'phone'] },
    );
    assert.deepEqual(people, [{ fullName: 'Kemi Ade', address: '4 Ring Road, Ibadan', phone: '08030001111' }]);
  });

  it('skips unfilled forms', async () => {
    const { people } = await extractText('Name: ____________\nEmail: ___________\nSex: Male / Female\nAge: ____');
    assert.deepEqual(people, []);
  });
});

describe('sections', () => {
  it('maps a next-of-kin section to the next-of-kin fields and skips referees', async () => {
    const { people } = await extractText(`Name: Chinedu Okafor
Phone: 0803 123 4567

NEXT OF KIN
Name: Mary Okafor
Relationship: Mother
Phone: 0805 765 4321

REFEREES
Name: Dr. Ada Obi
Phone: 0807 111 2222
ada.obi@example.com`, { fields: ['fullName', 'phone', 'email', 'nextOfKinName', 'nextOfKinRelationship', 'nextOfKinPhone'] });
    assert.deepEqual(people, [{
      fullName: 'Chinedu Okafor',
      phone: '08031234567',
      nextOfKinName: 'Mary Okafor',
      nextOfKinRelationship: 'Mother',
      nextOfKinPhone: '08057654321',
    }]);
  });

  it('splits "Next of Kin: name (relationship), phone" on one line', async () => {
    const { people } = await extractText('Name: Chinedu Okafor\nNext of Kin: Mrs. Mary Okafor (Mother), 0805 765 4321', {
      fields: ['fullName', 'nextOfKinName', 'nextOfKinRelationship', 'nextOfKinPhone'],
    });
    assert.deepEqual(people, [{
      fullName: 'Chinedu Okafor',
      nextOfKinName: 'Mary Okafor',
      nextOfKinRelationship: 'Mother',
      nextOfKinPhone: '08057654321',
    }]);
  });

  it('only treats "Relationship:" as next-of-kin inside a next-of-kin section', async () => {
    const { people } = await extractText('Name: Musa Bello\nRelationship: Married', { fields: ['fullName', 'nextOfKinRelationship'] });
    assert.deepEqual(people, [{ fullName: 'Musa Bello' }]);
  });
});

describe('several people', () => {
  const directory = `Name: John Doe
Email: john@example.com

Name: Jane Roe
Email: jane@example.com
Age: 41`;

  it('makes one record per person in auto mode', async () => {
    const { people, records } = await extractText(directory, { fields: ['fullName', 'email', 'age'] });
    assert.deepEqual(people, [
      { fullName: 'John Doe', email: 'john@example.com' },
      { fullName: 'Jane Roe', email: 'jane@example.com', age: 41 },
    ]);
    assert.equal(records[1].location, 'lines 4–6');
  });

  it('keeps one record per document in single mode', async () => {
    const { people } = await extractText(directory, { fields: ['fullName', 'email', 'age'], recordMode: 'single' });
    assert.deepEqual(people, [{ fullName: 'John Doe', email: 'john@example.com', age: 41 }]);
  });

  it('splits people listed line by line without blank lines', async () => {
    const { people } = await extractText(
      'Name: John Doe, Email: john@example.com, Phone: 0803 123 4567\nName: Jane Roe, Email: jane@example.com, Phone: 0805 765 4321',
      { fields: ['fullName', 'email', 'phone'] },
    );
    assert.deepEqual(people, [
      { fullName: 'John Doe', email: 'john@example.com', phone: '08031234567' },
      { fullName: 'Jane Roe', email: 'jane@example.com', phone: '08057654321' },
    ]);
  });

  it('splits an unlabelled contact list', async () => {
    const { people } = await extractText('Contact Mr. John Smith on 0803 123 4567 or john.smith@example.com\n\nContact Mrs. Grace Bello on 0805 765 4321 or grace@example.com', {
      fields: ['fullName', 'email', 'phone'],
    });
    assert.deepEqual(people, [
      { fullName: 'John Smith', email: 'john.smith@example.com', phone: '08031234567' },
      { fullName: 'Grace Bello', email: 'grace@example.com', phone: '08057654321' },
    ]);
  });
});

describe('unlabelled text', () => {
  it('treats an unlabelled info@ address as the organisation’s, not a person', async () => {
    const { people, records } = await extractText(
      'Dr. Amaka Obi\nMedical Director\ninfo@example.com\n\nGreenfield Clinic, 3 Hospital Road · info@example.com · support@example.com',
      { fields: ['fullName', 'email'] },
    );
    assert.deepEqual(people, [{ fullName: 'Amaka Obi', email: 'info@example.com' }]);
    assert.equal(records[0].values.email.confidence, 'low');
  });

  it('reads values from prose', async () => {
    const { people, records } = await extractText(
      'Hello, my name is Amina Bello. I am 32 years old and was born on 4th July, 1994. Reach me at amina [at] example [dot] com.',
      { fields: ['fullName', 'age', 'dateOfBirth', 'email'] },
    );
    assert.deepEqual(people, [{ fullName: 'Amina Bello', age: 32, dateOfBirth: '1994-07-04', email: 'amina@example.com' }]);
    assert.equal(records[0].values.fullName.confidence, 'medium');
  });

  it('takes a name-like first line above contact details (low confidence)', async () => {
    const { people, records } = await extractText('TUNDE BAKARE\ntunde.bakare@example.com | +234 802 555 0101\n\nWORK EXPERIENCE\nSoftware developer, 2019 - 2024', {
      fields: ['fullName', 'email', 'phone'],
    });
    assert.deepEqual(people, [{ fullName: 'Tunde Bakare', email: 'tunde.bakare@example.com', phone: '+2348025550101' }]);
    assert.equal(records[0].values.fullName.confidence, 'low');
    assert.equal(records[0].values.fullName.method, 'heuristic');
  });

  it('ignores numbers that are not phone numbers', async () => {
    const { people } = await extractText('Name: Ifeoma Eze\nWorked 2015 - 2020 at a firm with 1200 staff.', { fields: ['fullName', 'phone'] });
    assert.deepEqual(people, [{ fullName: 'Ifeoma Eze' }]);
  });
});

describe('options and derived fields', () => {
  it('follows the date order for ambiguous dates', async () => {
    const dmy = await extractText('DOB: 03/04/1990', { fields: ['dateOfBirth'] });
    const mdy = await extractText('DOB: 03/04/1990', { fields: ['dateOfBirth'], dateOrder: 'MDY' });
    assert.equal(dmy.people[0].dateOfBirth, '1990-04-03');
    assert.equal(mdy.people[0].dateOfBirth, '1990-03-04');
  });

  it('works out age from date of birth even when only age is selected', async () => {
    const { people, records } = await extractText('Name: Ada Obi\nDate of Birth: 1 January 2000', { fields: ['age'] });
    assert.deepEqual(people, [{ age: 26 }]);
    assert.equal(records[0].values.age.method, 'derived');
  });

  it('extracts custom fields by label or by pattern', async () => {
    const customFields = [
      { key: 'custom_lga', label: 'LGA', keywords: ['local government area'] },
      { key: 'custom_matric', label: 'Matric number', pattern: '\\b([A-Z]{3}/\\d{4}/\\d{3})\\b' },
      { key: 'custom_blood', label: 'Blood group' },
    ];
    const { people } = await extractText('Name: Ada Obi\nLocal Government Area: Nsukka\nBlood Group: O+\nRegistered as UNN/2019/123 last year.', {
      fields: ['fullName', 'custom_lga', 'custom_matric', 'custom_blood'],
      customFields,
    });
    assert.deepEqual(people, [{ fullName: 'Ada Obi', custom_lga: 'Nsukka', custom_matric: 'UNN/2019/123', custom_blood: 'O+' }]);
  });

  it('warns about an invalid custom pattern instead of failing', async () => {
    const { warnings, people } = await extractText('Name: Ada Obi', {
      fields: ['fullName', 'custom_bad'],
      customFields: [{ key: 'custom_bad', label: 'Bad', pattern: '([unclosed' }],
    });
    assert.deepEqual(people, [{ fullName: 'Ada Obi' }]);
    assert.match(warnings[0], /not a valid regular expression/);
  });
});
