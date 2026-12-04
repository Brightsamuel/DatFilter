import assert from 'node:assert/strict';
import { test } from 'node:test';
import writeExcelFile from 'write-excel-file/node';
import { extractFiles } from './helpers.js';

const file = (name, content) => ({ name, buffer: Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8') });

test('CSV with a header row: one record per row, columns matched by header', async () => {
  const csv = [
    'S/N,Full Name,E-mail Address,Phone Number,Date of Birth,Sex,Account Number',
    '1,ADA OBI,ada@example.com,0803 123 4567,12/03/1990,F,0123456789',
    '2,"Okafor, Chinedu",chinedu@example.com,+234 805 987 6543,1985-07-01,Male,0234567891',
  ].join('\n');
  const { people, records, documents } = await extractFiles([file('staff.csv', csv)]);
  assert.equal(documents[0].status, 'ok');
  assert.equal(documents[0].recordCount, 2);
  assert.deepEqual(people[0], {
    fullName: 'Ada Obi', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567',
    age: 36, dateOfBirth: '1990-03-12', gender: 'Female',
  });
  assert.equal(people[1].fullName, 'Chinedu Okafor');
  assert.equal(people[1].phone, '+2348059876543');
  assert.equal(records[0].location, 'row 2');
  assert.equal(records[0].values.email.confidence, 'high');
  assert.equal(records[0].values.email.method, 'column');
  assert.equal(records[0].values.email.snippet, 'E-mail Address: ada@example.com');
  assert.equal(records[0].values.age.method, 'derived');
});

test('CSV without a header: columns guessed from their content', async () => {
  const csv = 'Ada Obi,ada@example.com,08031234567,32\nChinedu Okafor,chinedu@example.com,08059876543,41\nBola Ade,bola@example.com,08021112222,29\n';
  const { people, records } = await extractFiles([file('list.csv', csv)]);
  assert.deepEqual(people.map((p) => [p.fullName, p.email, p.phone, p.age]), [
    ['Ada Obi', 'ada@example.com', '08031234567', 32],
    ['Chinedu Okafor', 'chinedu@example.com', '08059876543', 41],
    ['Bola Ade', 'bola@example.com', '08021112222', 29],
  ]);
  assert.equal(records[0].location, 'row 1');
  assert.equal(records[0].values.fullName.confidence, 'medium');
  assert.equal(records[0].values.age.confidence, 'low');
});

test('title rows, split names, next-of-kin columns and columns about other people', async () => {
  const csv = [
    'Staff list,,,,,,,',
    'Surname,Other Names,Next of Kin,Relationship,Next of Kin Phone,Next of Kin Address,Father\'s Name,Contact Info,Remarks',
    'Obi,Ada Ngozi,Mary Obi,Mother,0803 000 1111,"5 Aba Road, Enugu",John Obi,Email her at ada@example.com,Office: 0701 234 5678',
    'Okafor,Chinedu,Grace Okafor (Wife),,0805 000 2222,,Peter Okafor,Call after 5pm,',
  ].join('\n');
  const { people, records } = await extractFiles([file('staff.csv', csv)]);
  assert.equal(people.length, 2);
  assert.deepEqual(people[0], {
    fullName: 'Ada Ngozi Obi', firstName: 'Ada Ngozi', lastName: 'Obi', email: 'ada@example.com',
    nextOfKinName: 'Mary Obi', nextOfKinRelationship: 'Mother', nextOfKinPhone: '08030001111',
  });
  assert.equal(records[0].location, 'row 3');
  assert.equal(records[0].values.email.method, 'pattern');
  assert.equal(records[0].values.email.confidence, 'medium');
  assert.equal(records[0].values.phone, undefined); // "Remarks" isn't scanned: it may hold other people's numbers
  // "Grace Okafor (Wife)": the relationship comes out of the name cell
  assert.equal(people[1].nextOfKinName, 'Grace Okafor');
  assert.equal(people[1].nextOfKinRelationship, 'Wife');
});

test('"Relationship" alone is not the next of kin\'s without next-of-kin columns', async () => {
  const csv = 'Name,Relationship,Phone\nAda Obi,Single,08031234567\n';
  const { people } = await extractFiles([file('a.csv', csv)]);
  assert.deepEqual(people, [{ fullName: 'Ada Obi', firstName: 'Ada', lastName: 'Obi', phone: '08031234567' }]);
});

test('unknown headers: emails and phones found by content, other columns left alone', async () => {
  const csv = 'Person,Contact,Mobile Line,Joined,Score\nAda Obi,ada@example.com,08031234567,2015-04-01,77\nBola Ade,bola@example.com,08021112222,2019-09-12,64\n';
  const { people, records } = await extractFiles([file('a.csv', csv)]);
  assert.deepEqual(people[0], { fullName: 'Ada Obi', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567' });
  assert.equal(records[0].values.email.method, 'content');
  assert.equal(records[0].values.email.confidence, 'medium');
  assert.equal(people.length, 2);
});

test('a repeated header row is skipped; TSV works', async () => {
  const tsv = 'Name\tEmail\nAda Obi\tada@example.com\nName\tEmail\nBola Ade\tbola@example.com\n';
  const { people } = await extractFiles([file('a.tsv', tsv)], { fields: ['fullName', 'email'] });
  assert.deepEqual(people, [
    { fullName: 'Ada Obi', email: 'ada@example.com' },
    { fullName: 'Bola Ade', email: 'bola@example.com' },
  ]);
});

test('a two-column "Label | Value" sheet is read as a form', async () => {
  const csv = 'BIO DATA FORM,\nName:,Ada Obi\nEmail,ada@example.com\nPhone,0803 123 4567\nNext of Kin,\nName,Mary Obi\nPhone,0803 000 1111\n';
  const { people, records } = await extractFiles([file('form.csv', csv)]);
  assert.equal(people.length, 1);
  assert.deepEqual(people[0], {
    fullName: 'Ada Obi', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567',
    nextOfKinName: 'Mary Obi', nextOfKinPhone: '08030001111',
  });
  assert.equal(records[0].location, 'rows 2–7');
});

test('JSON: nested keys, address objects, next of kin, and keys about other things', async () => {
  const data = {
    results: [
      {
        id: { name: 'NIN', value: '12345678901' },
        name: { title: 'Mrs', first: 'Ada', last: 'Obi' },
        contact: { email: 'ada@example.com', phone: '0803 123 4567' },
        dob: { date: '1990-03-12T00:00:00.000Z', age: 36 },
        location: { street: { number: 12, name: 'Allen Avenue' }, city: 'Ikeja', coordinates: { latitude: '6.6' } },
        nextOfKin: { name: 'Mary Obi', relationship: 'Mother', phone: '08030001111' },
        employer: { name: 'Acme Ltd', phone: '012345678' },
        login: { username: 'adaobi', password: 'secret' },
      },
    ],
  };
  const { people, records, documents } = await extractFiles([file('people.json', JSON.stringify(data))]);
  assert.equal(documents[0].kind, 'table');
  assert.deepEqual(people[0], {
    fullName: 'Ada Obi', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567',
    address: '12 Allen Avenue, Ikeja', age: 36, dateOfBirth: '1990-03-12', nextOfKinName: 'Mary Obi',
    nextOfKinRelationship: 'Mother', nextOfKinPhone: '08030001111',
  });
  assert.equal(records[0].location, 'item 1');
  assert.equal(records[0].values.email.snippet, 'contact › email: ada@example.com');
});

test('JSON: camelCase keys, a single object, and JSON Lines', async () => {
  const flat = [{ fullName: 'Ada Obi', emailAddress: 'ADA@EXAMPLE.COM', phoneNumber: '08031234567', maritalStatus: 'married' }];
  const single = { firstName: 'Bola', lastName: 'Ade', email: 'bola@example.com' };
  const lines = '{"name":"Chi Eze","email":"chi@example.com"}\n{"name":"Dayo Ola","email":"dayo@example.com"}\n';
  const { people } = await extractFiles([
    file('flat.json', JSON.stringify(flat)),
    file('one.json', JSON.stringify(single)),
    file('people.jsonl', lines),
  ], { fields: ['fullName', 'email', 'phone', 'maritalStatus'] });
  assert.deepEqual(people, [
    { fullName: 'Ada Obi', email: 'ada@example.com', phone: '08031234567', maritalStatus: 'Married' },
    { fullName: 'Bola Ade', email: 'bola@example.com' },
    { fullName: 'Chi Eze', email: 'chi@example.com' },
    { fullName: 'Dayo Ola', email: 'dayo@example.com' },
  ]);
});

test('JSON that is not a list of people is read as text', async () => {
  const { people, documents } = await extractFiles([
    file('note.json', JSON.stringify({ message: 'Contact Ada Obi on ada@example.com' })),
    file('broken.json', '{ "name": "Ada Obi", email: ada@example.com'),
  ], { fields: ['email'] });
  assert.equal(documents[0].kind, 'table'); // a single object is one row
  assert.equal(documents[1].kind, 'text');
  assert.match(documents[1].note, /Not valid JSON/);
  assert.deepEqual(people, [{ email: 'ada@example.com' }, { email: 'ada@example.com' }]);
});

test('Excel: every sheet with data is read; numbers and dates keep their meaning', async () => {
  const buffer = await writeExcelFile([
    {
      sheet: 'Staff',
      data: [
        ['Name', 'Phone', 'DOB', 'Age'],
        ['Ada Obi', { value: 2348031234567, type: Number }, { value: new Date(Date.UTC(1990, 2, 12)), type: Date, format: 'dd/mm/yyyy' }, 36],
        ['Bola Ade', '08021112222', null, 29],
      ],
    },
    {
      sheet: 'Form',
      data: [
        ['Name:', 'Chi Eze'],
        ['Email:', 'chi@example.com'],
        ['Religion:', 'christian'],
      ],
    },
  ]).toBuffer();
  const { people, records, documents } = await extractFiles([file('staff.xlsx', buffer)], {
    fields: ['fullName', 'phone', 'dateOfBirth', 'age', 'email', 'religion'],
  });
  assert.deepEqual(documents.map((d) => [d.name, d.kind, d.status]), [
    ['staff.xlsx › Staff', 'table', 'ok'],
    ['staff.xlsx › Form', 'table', 'ok'],
  ]);
  assert.deepEqual(people, [
    { fullName: 'Ada Obi', phone: '2348031234567', dateOfBirth: '1990-03-12', age: 36 },
    { fullName: 'Bola Ade', phone: '08021112222', age: 29 },
    { fullName: 'Chi Eze', email: 'chi@example.com', religion: 'Christianity' },
  ]);
  // The sheet is already in the name ("staff.xlsx › Staff"), so the location is just the row.
  assert.deepEqual(records.map((r) => [r.sourceName, r.location]), [
    ['staff.xlsx › Staff', 'row 2'],
    ['staff.xlsx › Staff', 'row 3'],
    ['staff.xlsx › Form', 'rows 1–3'],
  ]);
});

test('old .xls files get a clear message', async () => {
  const { documents, records } = await extractFiles([file('old.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]))]);
  assert.equal(documents[0].status, 'unsupported');
  assert.match(documents[0].message, /Save the file as \.xlsx or \.csv/);
  assert.equal(records.length, 0);
});
