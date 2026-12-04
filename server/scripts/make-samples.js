// Writes sample files to try the app with: `npm run samples` (from the project root).
// Every person, address and organisation here is made up; emails use example.com
// and phone numbers use the 0800 555 01xx range.

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, WidthType } from 'docx';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import writeExcelFile from 'write-excel-file/node';

const OUT = fileURLToPath(new URL('../../samples/', import.meta.url));

// ---------------------------------------------------------------------------
// Plain text: a filled-in bio-data form with next of kin and referees

const bioDataForm = `STAFF BIO-DATA FORM

SECTION A: PERSONAL DETAILS
Surname: OKONKWO                 Other Names: Adaeze Chioma
Date of Birth: 14/02/1991        Sex: Female
Marital Status: Married          Religion: Christianity
State of Origin: Anambra         Nationality: Nigerian
Residential Address: 12 Palm Grove Close, Ikeja, Lagos
Phone Number: 0800 555 0101
E-mail: adaeze.okonkwo@example.com
Occupation: Accountant
Father's Name: Emeka Okonkwo
Place of Birth: Onitsha

SECTION B: NEXT OF KIN
Name: Chidi Okonkwo
Relationship: Husband
Phone: 0800 555 0102
Address: 12 Palm Grove Close, Ikeja, Lagos

SECTION C: REFEREES
1. Name: Dr. Bola Adeyemi
   Phone: 0800 555 0103
   Email: bola.adeyemi@example.com
2. Name: Mrs. Funke Ojo
   Phone: 0800 555 0104

Declaration: I certify that the information above is correct.
Signature: ________________      Date: 03/12/2026
`;

// ---------------------------------------------------------------------------
// Markdown notes: people mentioned in sentences, no labels

const notes = `# Notes from the community outreach

Met with several volunteers this week.

My name is Ifeoma Chukwu and I coordinate the youth programme. I am 29 years old.
You can reach me on ifeoma.chukwu@example.com or 0800 555 0181.

Our treasurer, Mr. Babatunde Lawal, was born on 5th of June, 1978.
His email is b.lawal [at] example [dot] com.
`;

// ---------------------------------------------------------------------------
// CSV: a staff list with a title row, split names and next-of-kin columns

const staffCsv = [
  'Kestrel Logistics Ltd - Staff List (December 2026),,,,,,,,,',
  'Surname,Other Names,Email Address,Phone,Date of Birth,Sex,State of Origin,Next of Kin,Relationship,NOK Phone',
  'Bakare,Tunde Samuel,tunde.bakare@example.com,0800 555 0111,03/07/1988,M,Ogun,Bisi Bakare,Wife,0800 555 0112',
  'Eze,Grace Nneka,grace.eze@example.com,0800 555 0113,21/11/1993,F,Enugu,Paul Eze,Father,0800 555 0114',
  'Ibrahim,Musa,musa.ibrahim@example.com,+234 800 555 0115,1985-01-30,Male,Kano,Aisha Ibrahim (Sister),,0800 555 0116',
  'Uche,Ngozi,ngozi.uche@example.com,0800 555 0117,09/05/1999,Female,Imo,Ifeoma Uche,Mother,',
  'Nwosu,Kelechi,,0800 555 0119,17/08/1990,M,Abia,,,',
  'Bello,Fatima,fatima.bello@example.com,0800 555 0120,,F,Kwara,Sani Bello,Brother,0800 555 0121',
].join('\r\n');

// ---------------------------------------------------------------------------
// JSON: nested records, as an API might return them

const peopleJson = {
  source: 'Members API export',
  exportedAt: '2026-12-01T09:00:00Z',
  data: {
    members: [
      {
        id: 101,
        name: { title: 'Mr', first: 'Kwame', last: 'Mensah' },
        contact: { email: 'kwame.mensah@example.com', phone: '+233 20 555 0131' },
        dob: { date: '1987-04-18', age: 39 },
        gender: 'male',
        nationality: 'Ghanaian',
        address: { street: '14 Ring Road', city: 'Accra', country: 'Ghana' },
        nextOfKin: { name: 'Efua Mensah', relationship: 'Spouse', phone: '+233 20 555 0132' },
        employer: { name: 'Harbour Freight Co.', phone: '+233 30 555 0100' },
      },
      {
        id: 102,
        name: { title: 'Ms', first: 'Zainab', last: 'Yusuf' },
        contact: { email: 'zainab.yusuf@example.com', phone: '0800 555 0133' },
        dob: { date: '1996-09-02', age: 30 },
        gender: 'female',
        nationality: 'Nigerian',
        address: { street: '3 Ahmadu Bello Way', city: 'Kaduna', country: 'Nigeria' },
        nextOfKin: { name: 'Hassan Yusuf', relationship: 'Brother', phone: '0800 555 0134' },
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// Excel: a members list, and a one-person form on a second sheet

async function contactsXlsx() {
  return writeExcelFile([
    {
      sheet: 'Members',
      data: [
        ['Name', 'E-mail', 'Mobile', 'Age', 'Occupation', 'Marital Status'],
        ['Oluwaseun Adebayo', 'seun.adebayo@example.com', '0800 555 0141', 34, 'Civil Engineer', 'Married'],
        ['Hauwa Garba', 'hauwa.garba@example.com', '0800 555 0143', 27, 'Pharmacist', 'Single'],
        ['Emeka Nnamdi', 'emeka.nnamdi@example.com', '0800 555 0144', 45, 'Farmer', 'Married'],
        ['Amina Sule', '', '0800 555 0145', 22, 'Student', 'single'],
      ],
    },
    {
      sheet: 'Applicant',
      data: [
        ['Full Name:', 'Sarah Collins'],
        ['Date of Birth:', { value: new Date(Date.UTC(1995, 5, 2)), type: Date, format: 'dd/mm/yyyy' }],
        ['Email:', 'sarah.collins@example.com'],
        ['Phone:', '0800 555 0146'],
        ['Religion:', 'Christian'],
        ['Next of Kin:', 'Mark Collins (Brother), 0800 555 0147'],
      ],
    },
  ]).toBuffer();
}

// ---------------------------------------------------------------------------
// Word: an application form with a table of personal details

async function applicationDocx() {
  const cell = (text) =>
    new TableCell({ children: [new Paragraph(text)], width: { size: 25, type: WidthType.PERCENTAGE } });
  const row = (...texts) => new TableRow({ children: texts.map(cell) });
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: 'EMPLOYMENT APPLICATION FORM', heading: HeadingLevel.HEADING_1 }),
          new Paragraph('Position applied for: Logistics Officer'),
          new Paragraph({ text: 'Personal Information', heading: HeadingLevel.HEADING_2 }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              row('Surname', 'Danjuma', 'First Name', 'Halima'),
              row('Date of Birth', '25 August 1992', 'Gender', 'Female'),
              row('Marital Status', 'Single', 'State of Origin', 'Plateau'),
              row('Email', 'halima.danjuma@example.com', 'Phone', '0800 555 0151'),
            ],
          }),
          new Paragraph('Home Address: Plot 7, Rayfield, Jos'),
          new Paragraph({ text: 'Next of Kin', heading: HeadingLevel.HEADING_2 }),
          new Paragraph('Name: Yakubu Danjuma'),
          new Paragraph('Relationship: Father'),
          new Paragraph('Phone: 0800 555 0152'),
          new Paragraph({ text: 'Referees', heading: HeadingLevel.HEADING_2 }),
          new Paragraph('Name: Prof. Daniel Gyang, University of Jos, 0800 555 0153'),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

// ---------------------------------------------------------------------------
// PDFs: a CV with a text layer, a filled-in form, and a "scan" with no text

async function cvPdf() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const lines = [
    ['CHIOMA NDUKWE', bold, 20],
    ['Software Developer', regular, 12],
    ['chioma.ndukwe@example.com  |  0800 555 0161  |  Port Harcourt, Rivers State', regular, 11],
    ['', regular, 11],
    ['PERSONAL DETAILS', bold, 13],
    ['Date of Birth: 2nd of October, 1994', regular, 11],
    ['Nationality: Nigerian', regular, 11],
    ['Marital Status: Single', regular, 11],
    ['', regular, 11],
    ['PROFILE', bold, 13],
    ['Backend developer with six years of experience building payment systems.', regular, 11],
    ['', regular, 11],
    ['WORK EXPERIENCE', bold, 13],
    ['Senior Developer, Rivers Fintech Ltd (2021 - present)', regular, 11],
    ['Developer, Garden City Software (2018 - 2021)', regular, 11],
    ['', regular, 11],
    ['REFERENCES', bold, 13],
    ['Available on request.', regular, 11],
  ];
  let y = 790;
  for (const [text, font, size] of lines) {
    if (text) page.drawText(text, { x: 50, y, size, font });
    y -= size + 9;
  }
  return Buffer.from(await pdf.save());
}

async function registrationFormPdf() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  page.drawText('CLUB MEMBERSHIP REGISTRATION', { x: 50, y: 780, size: 16, font: bold });
  const form = pdf.getForm();
  const fields = [
    ['Full Name', 'Ifeanyi Okafor'],
    ['Email', 'ifeanyi.okafor@example.com'],
    ['Phone Number', '0800 555 0191'],
    ['Age', '27'],
    ['Gender', 'Male'],
    ['Occupation', 'Graphic Designer'],
  ];
  fields.forEach(([label, value], i) => {
    const y = 720 - i * 40;
    page.drawText(label, { x: 50, y: y + 5, size: 11, font });
    const field = form.createTextField(label);
    field.setText(value);
    field.addToPage(page, { x: 180, y, width: 300, height: 22 });
  });
  return Buffer.from(await pdf.save());
}

async function scannedFormPdf() {
  // Only shapes, no text: what a scanned page looks like to a computer.
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  page.drawRectangle({ x: 40, y: 40, width: 515, height: 762, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 1 });
  for (let i = 0; i < 12; i += 1) {
    page.drawLine({ start: { x: 200, y: 700 - i * 45 }, end: { x: 520, y: 700 - i * 45 }, color: rgb(0.5, 0.5, 0.5) });
    page.drawRectangle({ x: 60, y: 695 - i * 45, width: 110, height: 12, color: rgb(0.85, 0.85, 0.85) });
  }
  return Buffer.from(await pdf.save());
}

// ---------------------------------------------------------------------------
// HTML: a team page with profile cards and a staff table

const teamPage = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Our Team – Greenfield Clinic</title>
  <style>body { font-family: sans-serif; } .card { border: 1px solid #ccc; padding: 1em; margin: 1em 0; }</style>
</head>
<body>
  <header>
    <h1>Greenfield Clinic</h1>
    <nav><a href="/">Home</a> · <a href="/team">Team</a> · <a href="/contact">Contact</a></nav>
  </header>
  <main>
    <h2>Leadership</h2>
    <div class="card">
      <h3>Dr. Amaka Obi</h3>
      <p>Medical Director</p>
      <p><a href="mailto:amaka.obi@example.com">Email Dr. Obi</a> · <a href="tel:+2348005550171">Call</a></p>
    </div>
    <div class="card">
      <h3>Mr. Segun Afolabi</h3>
      <p>Head of Administration</p>
      <p>segun.afolabi@example.com</p>
    </div>
    <h2>Nursing staff</h2>
    <table>
      <thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Extension</th></tr></thead>
      <tbody>
        <tr><td>Blessing Udo</td><td>Senior Nurse</td><td>blessing.udo@example.com</td><td>204</td></tr>
        <tr><td>Femi Johnson</td><td>Nurse</td><td>femi.johnson@example.com</td><td>205</td></tr>
      </tbody>
    </table>
  </main>
  <footer>Greenfield Clinic, 3 Hospital Road, Abeokuta · info@example.com</footer>
</body>
</html>
`;

// ---------------------------------------------------------------------------

const files = [
  ['bio-data-form.txt', bioDataForm],
  ['outreach-notes.md', notes],
  ['staff-list.csv', staffCsv],
  ['members.json', `${JSON.stringify(peopleJson, null, 2)}\n`],
  ['contacts.xlsx', await contactsXlsx()],
  ['application-form.docx', await applicationDocx()],
  ['cv.pdf', await cvPdf()],
  ['registration-form.pdf', await registrationFormPdf()],
  ['scanned-form.pdf', await scannedFormPdf()],
  ['team-page.html', teamPage],
];

await mkdir(OUT, { recursive: true });
for (const [name, content] of files) await writeFile(join(OUT, name), content);
console.log(`Wrote ${files.length} sample files to ${OUT}`);
