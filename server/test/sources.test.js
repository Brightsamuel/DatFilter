import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow } from 'docx';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import writeExcelFile from 'write-excel-file/node';
import { checkAddress, checkUrl } from '../src/sources/url.js';
import { extractFiles, extractText, extractUrls, simplify, stubBrowser } from './helpers.js';

const file = (name, content) => ({ name, buffer: Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8') });

async function makePdf(lines, { fields = {} } = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  lines.forEach((line, i) => page.drawText(line, { x: 50, y: 790 - i * 20, size: 12, font }));
  const form = pdf.getForm();
  Object.entries(fields).forEach(([name, value], i) => {
    const field = form.createTextField(name);
    field.setText(value);
    field.addToPage(page, { x: 300, y: 600 - i * 30, width: 200, height: 20 });
  });
  return Buffer.from(await pdf.save());
}

const cell = (text) => new TableCell({ children: [new Paragraph(text)] });
const row = (...texts) => new TableRow({ children: texts.map(cell) });

describe('web pages (HTML)', () => {
  const page = `<!DOCTYPE html>
<html><head><title>Our team</title><script>var email = "bot@example.com";</script></head>
<body>
  <nav><a href="/">Home</a> | <a href="/team">Team</a></nav>
  <div class="card">
    <h3>Ada Obi</h3>
    <div>Senior Engineer</div>
    <div><a href="mailto:ada@example.com">Send Ada an email</a></div>
    <div><a href="tel:+2348031234567">Call</a></div>
  </div>
  <div class="card">
    <h3>Chinedu Okafor</h3>
    <div>chinedu@example.com</div>
  </div>
  <p hidden>Secret: hidden@example.com</p>
  <table>
    <tr><th>Full name</th><th>E-mail</th><th>Phone</th></tr>
    <tr><td>Bola Ade</td><td>bola@example.com</td><td>0802 111 2222</td></tr>
    <tr><td>Dayo Ola</td><td><a href="mailto:dayo@example.com">email</a></td><td>0809 333 4444</td></tr>
  </table>
</body></html>`;

  it('reads text in blocks, a people table as its own document, and skips hidden parts', async () => {
    const { documents, people, records } = await extractFiles([file('team.html', page)], { fields: ['fullName', 'email', 'phone'] });
    assert.deepEqual(documents.map((d) => [d.name, d.kind, d.recordCount]), [
      ['team.html', 'text', 2],
      ['team.html › table 1', 'table', 2],
    ]);
    assert.deepEqual(people, [
      { fullName: 'Ada Obi', email: 'ada@example.com', phone: '+2348031234567' },
      { fullName: 'Chinedu Okafor', email: 'chinedu@example.com' },
      { fullName: 'Bola Ade', email: 'bola@example.com', phone: '08021112222' },
      { fullName: 'Dayo Ola', email: 'dayo@example.com', phone: '08093334444' },
    ]);
    assert.equal(records[2].location, 'row 2');
    assert.ok(!JSON.stringify(people).includes('hidden@') && !JSON.stringify(people).includes('bot@'));
  });

  it('reads a "Label | Value" table as part of the page text', async () => {
    const html = `<html><body><h1>Profile</h1>
      <table><tr><th>Name</th><td>Ada Obi</td></tr><tr><th>Date of birth</th><td>12 March 1990</td></tr>
      <tr><th>State of origin</th><td>Enugu</td></tr></table>
      <p>Email: ada@example.com</p></body></html>`;
    const { documents, people } = await extractFiles([file('profile.htm', html)], { fields: ['fullName', 'dateOfBirth', 'age', 'stateOfOrigin', 'email'] });
    assert.equal(documents.length, 1);
    assert.deepEqual(people, [{ fullName: 'Ada Obi', dateOfBirth: '1990-03-12', age: 36, stateOfOrigin: 'Enugu', email: 'ada@example.com' }]);
  });

  it('recognises HTML by its content whatever the file is called', async () => {
    const { documents } = await extractFiles([file('page.txt', '<!doctype html><p>Name: Ada Obi</p>')], { fields: ['fullName'] });
    assert.equal(documents[0].sourceType, 'html');
  });
});

describe('the people data pages give search engines (schema.org)', () => {
  const fields = ['fullName', 'email', 'phone', 'address', 'dateOfBirth', 'gender', 'nationality', 'occupation'];
  const fromPeopleData = (result) =>
    result.records.filter((r) => r.sourceName.endsWith('› people data')).map((r) => [r.location, simplify(r)]);
  const jsonLd = (data) => `<script type="application/ld+json">${typeof data === 'string' ? data : JSON.stringify(data)}</script>`;

  const page = `<!DOCTYPE html><html><head>
    ${jsonLd({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          name: 'Acme Clinic',
          employee: [
            {
              '@type': ['Person', 'Patient'],
              name: 'Ada Obi',
              email: 'mailto:ada@example.com',
              telephone: '+234 803 123 4567',
              birthDate: '1990-03-12',
              gender: 'https://schema.org/Female',
              nationality: { '@type': 'Country', name: 'Nigeria' },
              jobTitle: 'Senior Engineer',
              address: { '@type': 'PostalAddress', streetAddress: '12 Allen Avenue', addressLocality: 'Ikeja', addressRegion: 'Lagos' },
              spouse: { '@type': 'Person', name: 'Emeka Obi', telephone: '0803 000 1111' },
            },
            { '@type': 'http://schema.org/Person', givenName: 'Chi', familyName: 'Eze', email: 'chi@example.com' },
          ],
        },
        { '@type': 'Article', headline: 'News', author: { '@type': 'Person', name: 'Blog Writer' } },
      ],
    })}
    ${jsonLd('{ "@type": "Person", "name": "Broken", ')}
  </head><body><h1>About us</h1></body></html>`;

  it('reads JSON-LD people, wherever they sit in the data', async () => {
    const result = await extractFiles([file('about.html', page)], { fields: [...fields, 'firstName', 'lastName'] });
    assert.deepEqual(result.documents.map((d) => [d.name, d.kind, d.recordCount, d.note]), [
      ['about.html', 'text', 0, null],
      ['about.html › people data', 'table', 2, 'From the people data the page gives search engines (schema.org).'],
    ]);
    assert.deepEqual(fromPeopleData(result), [
      [
        'person 1',
        {
          fullName: 'Ada Obi', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '+2348031234567',
          address: '12 Allen Avenue, Ikeja, Lagos', dateOfBirth: '1990-03-12', gender: 'Female', nationality: 'Nigeria',
          occupation: 'Senior Engineer',
        },
      ],
      ['person 2', { fullName: 'Chi Eze', firstName: 'Chi', lastName: 'Eze', email: 'chi@example.com' }],
    ]);
    // Not people of their own: a spouse (a detail of Ada's), a blog post's author with only a name, broken JSON.
    assert.ok(!/Emeka|Blog Writer|Broken/.test(JSON.stringify(result.records)));
  });

  it('reads microdata people, leaving out the people inside them', async () => {
    const html = `<html><body>
      <div itemscope itemtype="https://schema.org/Person">
        <h2 itemprop="name">Bola Ade</h2>
        <p itemprop="jobTitle">Nurse</p>
        <a itemprop="email" href="mailto:bola@example.com">Email Bola</a>
        <meta itemprop="birthDate" content="1988-07-04">
        <p itemprop="address" itemscope itemtype="https://schema.org/PostalAddress">
          <span itemprop="streetAddress">5 Broad Street</span>, <span itemprop="addressLocality">Lagos</span>
        </p>
        <div itemprop="spouse" itemscope itemtype="https://schema.org/Person">
          Married to <span itemprop="name">Tunde Ade</span>, <span itemprop="telephone">0803 000 1111</span>
        </div>
      </div>
      <div itemscope itemtype="https://schema.org/Person"><span itemprop="name">Name Only</span></div>
    </body></html>`;
    const result = await extractFiles([file('nurse.html', html)], { fields });
    assert.deepEqual(fromPeopleData(result), [
      ['person 1', { fullName: 'Bola Ade', email: 'bola@example.com', address: '5 Broad Street, Lagos', dateOfBirth: '1988-07-04', occupation: 'Nurse' }],
    ]);
  });

  it('gives each person once when a page describes them both ways', async () => {
    const both = `<html><head>${jsonLd({ '@type': 'Person', name: 'Ada Obi', email: 'ada@example.com' })}</head><body>
      <div itemscope itemtype="https://schema.org/Person"><span itemprop="name">Ada Obi</span>
      <span itemprop="email">ada@example.com</span></div></body></html>`;
    const result = await extractFiles([file('ada.html', both)], { fields: ['fullName', 'email'] });
    assert.deepEqual(fromPeopleData(result), [['person 1', { fullName: 'Ada Obi', email: 'ada@example.com' }]]);
  });

  it('works for links too', async () => {
    const fetch = async () => new Response(page, { headers: { 'content-type': 'text/html' } });
    const result = await extractUrls(['https://example.com/about'], { fields: ['fullName', 'email'], deps: { fetch } });
    assert.deepEqual(result.documents.map((d) => d.name), ['example.com/about', 'example.com/about › people data']);
    assert.deepEqual(result.people, [
      { fullName: 'Ada Obi', email: 'ada@example.com' },
      { fullName: 'Chi Eze', email: 'chi@example.com' },
    ]);
  });
});

describe('Word documents', () => {
  it('reads paragraphs and tables', async () => {
    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({ text: 'APPLICATION FORM', heading: HeadingLevel.HEADING_1 }),
            new Paragraph('Full Name: Ada Obi'),
            new Paragraph('Phone: 0803 123 4567'),
            new Table({ rows: [row('Email', 'ada@example.com'), row('Marital Status', 'Married')] }),
            new Paragraph({ text: 'Next of Kin', heading: HeadingLevel.HEADING_2 }),
            new Paragraph('Name: Mary Obi'),
            new Paragraph('Relationship: Mother'),
          ],
        },
      ],
    });
    const buffer = await Packer.toBuffer(doc);
    const { documents, people } = await extractFiles([file('form.docx', buffer)], {
      fields: ['fullName', 'phone', 'email', 'maritalStatus', 'nextOfKinName', 'nextOfKinRelationship'],
    });
    assert.equal(documents[0].status, 'ok');
    assert.deepEqual(people, [
      {
        fullName: 'Ada Obi', phone: '08031234567', email: 'ada@example.com', maritalStatus: 'Married',
        nextOfKinName: 'Mary Obi', nextOfKinRelationship: 'Mother',
      },
    ]);
  });

  it('explains that old .doc files need saving as .docx', async () => {
    const { documents } = await extractFiles([file('old.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))]);
    assert.equal(documents[0].status, 'unsupported');
    assert.match(documents[0].message, /Save the file as \.docx or PDF/);
  });
});

describe('PDF', () => {
  it('reads the text layer', async () => {
    const buffer = await makePdf(['CURRICULUM VITAE', 'Name: Ada Obi', 'Email: ada@example.com', 'Date of Birth: 12/03/1990']);
    const { documents, people } = await extractFiles([file('cv.pdf', buffer)], { fields: ['fullName', 'email', 'age'] });
    assert.equal(documents[0].kind, 'text');
    assert.deepEqual(people, [{ fullName: 'Ada Obi', email: 'ada@example.com', age: 36 }]);
  });

  it('reads the values typed into a fillable form', async () => {
    const buffer = await makePdf(['STAFF BIO-DATA FORM', 'Full name', 'Email address'], {
      fields: { full_name: 'Ada Obi', emailAddress: 'ada@example.com', Religion: 'Islam' },
    });
    const { documents, people } = await extractFiles([file('form.pdf', buffer)], { fields: ['fullName', 'email', 'religion'] });
    assert.match(documents[0].note, /3 filled-in form fields/);
    assert.deepEqual(people, [{ fullName: 'Ada Obi', email: 'ada@example.com', religion: 'Islam' }]);
  });

  it('marks a PDF without text (a scan) as needing AI mode', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([595, 842]).drawRectangle({ x: 50, y: 50, width: 200, height: 100, color: rgb(0.8, 0.8, 0.8) });
    const { documents, records } = await extractFiles([file('scan.pdf', Buffer.from(await pdf.save()))]);
    assert.equal(documents[0].kind, 'visual');
    assert.equal(documents[0].status, 'needs-ai');
    assert.match(documents[0].message, /Only AI mode can read/);
    assert.equal(records.length, 0);
  });

  it('recognises a PDF by its content even without the extension', async () => {
    const buffer = await makePdf(['Email: ada@example.com']);
    const { documents, people } = await extractFiles([file('download', buffer)], { fields: ['email'] });
    assert.deepEqual([documents[0].sourceType, documents[0].status], ['pdf', 'ok']);
    assert.deepEqual(people, [{ email: 'ada@example.com' }]);
  });
});

describe('images', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

  it('are kept for AI mode, typed by their content', async () => {
    const { documents } = await extractFiles([file('photo.jpg', png)]);
    assert.equal(documents[0].kind, 'visual');
    assert.equal(documents[0].status, 'needs-ai');
  });

  it('refuses files that only pretend to be images, and images over 5 MB', async () => {
    const { documents } = await extractFiles([
      file('fake.png', Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])),
      file('huge.png', Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)])),
    ]);
    assert.deepEqual(documents.map((d) => d.status), ['unsupported', 'unsupported']);
    assert.match(documents[0].message, /isn’t a PNG, JPEG, GIF or WebP/);
    assert.match(documents[1].message, /over 5 MB/);
  });
});

describe('links', () => {
  const pages = {
    'https://example.com/team': () => new Response('<html><body><p>Name: Ada Obi</p><p>Email: ada@example.com</p></body></html>', {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }),
    'https://example.com/old-team': () => new Response(null, { status: 301, headers: { location: '/team' } }),
    'https://example.com/sneaky': () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:3001/api/meta' } }),
    'https://example.com/loop': () => new Response(null, { status: 302, headers: { location: '/loop' } }),
    'https://example.com/missing': () => new Response('Not here', { status: 404, statusText: 'Not Found' }),
    'https://example.com/huge.csv': () => new Response('x', { headers: { 'content-length': String(11 * 1024 * 1024) } }),
    'https://example.com/export?format=csv': () => new Response('Name,Email\nBola Ade,bola@example.com\n', {
      headers: { 'content-type': 'text/csv' },
    }),
    'https://example.com/slow': () => {
      throw new DOMException('The operation timed out.', 'TimeoutError');
    },
  };
  const requested = [];
  const fetchStub = async (url, init) => {
    requested.push(url);
    assert.equal(init.redirect, 'manual');
    const make = pages[url];
    if (!make) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
    return make();
  };

  it('downloads pages and files and reads them like uploads', async () => {
    const { documents, people } = await extractUrls(['https://example.com/old-team', 'https://example.com/export?format=csv'], {
      fields: ['fullName', 'email'],
      deps: { fetch: fetchStub },
    });
    assert.deepEqual(people, [
      { fullName: 'Ada Obi', email: 'ada@example.com' },
      { fullName: 'Bola Ade', email: 'bola@example.com' },
    ]);
    assert.deepEqual(documents.map((d) => [d.sourceType, d.url]), [
      ['html', 'https://example.com/team'],
      ['csv', 'https://example.com/export?format=csv'],
    ]);
  });

  it('reports each problem on its own link', async () => {
    const urls = [
      'https://example.com/sneaky', 'https://example.com/loop', 'https://example.com/missing', 'https://example.com/huge.csv',
      'https://example.com/slow', 'https://nowhere.example/', 'file:///etc/passwd', 'not a link',
    ];
    requested.length = 0;
    const { documents } = await extractUrls(urls, { deps: { fetch: fetchStub } });
    assert.ok(documents.every((d) => d.status === 'error'));
    const messages = documents.map((d) => d.message);
    assert.match(messages[0], /private network are blocked/);
    assert.match(messages[1], /redirects too many times/);
    assert.match(messages[2], /404 Not Found/);
    assert.match(messages[3], /larger than 10 MB/);
    assert.match(messages[4], /No answer within 15 seconds/);
    assert.match(messages[5], /ENOTFOUND/);
    assert.match(messages[6], /Only http:\/\/ and https:\/\//);
    assert.match(messages[7], /isn’t a valid link/);
    assert.ok(!requested.some((u) => u.includes('127.0.0.1')), 'the private address was never requested');
  });

  it('blocks this computer and private networks', () => {
    const blocked = [
      'http://localhost:3001/', 'http://app.localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://10.1.2.3/',
      'http://172.20.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/',
      'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://0.0.0.0/',
    ];
    for (const url of blocked) assert.ok(checkUrl(url).error, url);
    for (const url of ['https://example.com/a', 'http://8.8.8.8/', 'https://[2606:4700::1111]/']) assert.ok(checkUrl(url).url, url);
  });

  it('also refuses names that lead to this computer or a private network', async () => {
    const addresses = {
      'localtest.me': ['127.0.0.1'],
      'intranet.example': ['10.0.0.5'],
      'mixed.example': ['93.184.215.14', '::1'],
      'example.com': ['93.184.215.14', '2606:2800:21f:cb07:6820:80da:af6b:8b2c'],
    };
    const lookup = async (host) => {
      if (!addresses[host]) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
      return addresses[host].map((address) => ({ address }));
    };
    for (const url of ['http://localtest.me:3001/api/meta', 'https://intranet.example/', 'https://mixed.example/']) {
      assert.match((await checkAddress(url, lookup)).error, /leads to this computer or to a private network/, url);
    }
    assert.equal((await checkAddress('https://example.com/team', lookup)).url.href, 'https://example.com/team');
    assert.match((await checkAddress('https://nowhere.example/', lookup)).error, /Couldn’t find the site \(ENOTFOUND\)/);
    assert.match((await checkAddress('http://127.0.0.1/', lookup)).error, /private network are blocked/);
  });
});

describe('pages built by JavaScript', () => {
  const shell = `<!DOCTYPE html><html><head><title>Our team</title><script type="module" src="/assets/index-4f2a.js"></script></head>
    <body><noscript>You need to enable JavaScript to run this app.</noscript><div id="root"></div></body></html>`;
  const shown = '<!DOCTYPE html><html><body><div id="root"><h1>Our team</h1><p>Name: Ada Obi</p><p>Email: ada@example.com</p></div></body></html>';
  const pages = {
    'https://example.com/team': shell,
    'https://example.com/angular': '<html><body><app-root></app-root><script src="main.js"></script></body></html>',
    'https://example.com/svelte': '<html><body><p>Loading…</p><script src="/build/bundle.js"></script></body></html>',
    'https://example.com/short':
      '<html><body><h1>Contact</h1><p>Name: Ada Obi</p><p>Email: ada@example.com</p><script src="/stats.js"></script></body></html>',
    'https://example.com/hello': '<html><body><p>Hello</p></body></html>',
    'https://example.com/blazor': '<html><body><div id="app">Loading...</div><script src="_framework/blazor.webassembly.js"></script></body></html>',
    'https://example.com/vue':
      '<html><body><div id="app"><h1>Our team</h1><p>Name: Bola Ade</p><p>Email: bola@example.com</p></div><script src="/app.js"></script></body></html>',
  };
  const fetch = async (url) => new Response(pages[url], { headers: { 'content-type': 'text/html' } });
  const fields = ['fullName', 'email'];

  it('are marked as needing the browser, with advice that suits its state', async () => {
    const advice = {
      missing: /built by JavaScript, so its text isn’t in what the site sends. The browser engine can read it, once it’s set up/,
      installing: /is being set up: run again when it’s ready/,
      failed: /but setting it up failed/,
    };
    for (const [state, message] of Object.entries(advice)) {
      const { documents, records } = await extractUrls(['https://example.com/team'], { fields, deps: { fetch, browser: stubBrowser(state) } });
      assert.deepEqual(documents.map((d) => [d.status, d.url]), [['needs-browser', 'https://example.com/team']]);
      assert.match(documents[0].message, message);
      assert.equal(records.length, 0);
    }
    const others = ['https://example.com/angular', 'https://example.com/svelte', 'https://example.com/blazor'];
    const { documents } = await extractUrls(others, { fields, deps: { fetch } });
    assert.deepEqual(documents.map((d) => d.status), ['needs-browser', 'needs-browser', 'needs-browser']);
  });

  it('are read with the browser once it’s set up', async () => {
    const asked = [];
    const browser = stubBrowser('ready', async (url, { signal }) => {
      asked.push(url);
      assert.ok(signal === undefined || signal instanceof AbortSignal);
      return { html: shown, finalUrl: url };
    });
    const { documents, people } = await extractUrls(['https://example.com/team'], { fields, deps: { fetch, browser } });
    assert.deepEqual(asked, ['https://example.com/team']);
    assert.deepEqual(documents.map((d) => [d.name, d.status, d.url, d.note]), [
      ['example.com/team', 'ok', 'https://example.com/team', 'Read with a browser: this page is built by JavaScript.'],
    ]);
    assert.deepEqual(people, [{ fullName: 'Ada Obi', email: 'ada@example.com' }]);
  });

  it('say so when the browser can’t read them', async () => {
    const browser = stubBrowser('ready', async () => {
      throw new Error('No answer within 30 seconds.');
    });
    const { documents } = await extractUrls(['https://example.com/team'], { fields, deps: { fetch, browser } });
    assert.equal(documents[0].status, 'error');
    assert.equal(documents[0].message, 'This page is built by JavaScript, and reading it with the browser failed: No answer within 30 seconds.');
  });

  it('are told apart from short pages and apps that send their text', async () => {
    const browser = stubBrowser('ready', async () => assert.fail('these pages don’t need the browser'));
    const urls = ['https://example.com/short', 'https://example.com/hello', 'https://example.com/vue'];
    const { documents, people } = await extractUrls(urls, { fields, deps: { fetch, browser } });
    assert.deepEqual(documents.map((d) => d.status), ['ok', 'ok', 'ok']);
    assert.deepEqual(people, [
      { fullName: 'Ada Obi', email: 'ada@example.com' },
      { fullName: 'Bola Ade', email: 'bola@example.com' },
    ]);
  });

  it('as a file or pasted page source get a note: the browser needs the link', async () => {
    const fromFile = await extractFiles([file('team.html', shell)], { fields });
    const pasted = await extractText(shell, { fields });
    for (const { documents } of [fromFile, pasted]) {
      assert.notEqual(documents[0].status, 'needs-browser');
      assert.match(documents[0].note, /seems to be built by JavaScript, so its text isn’t here. To read it, add its link in the Links tab/);
    }
  });
});

describe('recognising the content when the name says nothing', () => {
  const list = [
    { firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '0803 123 4567' },
    { firstName: 'Bola', lastName: 'Ade', email: 'bola@example.com', phone: '0802 111 2222' },
  ];
  const expected = [
    { fullName: 'Ada Obi', email: 'ada@example.com', phone: '08031234567' },
    { fullName: 'Bola Ade', email: 'bola@example.com', phone: '08021112222' },
  ];
  const fields = ['fullName', 'email', 'phone'];

  it('reads JSON in a file without an extension, or in one called .txt', async () => {
    const json = JSON.stringify(list, null, 2);
    const { documents, people } = await extractFiles([file('export', json), file('export.txt', json)], { fields });
    assert.deepEqual(documents.map((d) => [d.kind, d.note]), [
      ['table', 'Recognised from its content as JSON.'],
      ['table', 'Recognised from its content as JSON.'],
    ]);
    assert.deepEqual(people, [...expected, ...expected]);
  });

  it('reads pasted JSON: a whole list, items copied without the brackets, and JSON Lines', async () => {
    const whole = JSON.stringify(list, null, 2);
    const items = `${whole.slice(whole.indexOf('{'), whole.lastIndexOf('}') + 1)},`; // "{...},\n  {...},"
    const lines = list.map((item) => JSON.stringify(item)).join('\n');
    for (const text of [whole, items, lines]) {
      const { documents, people } = await extractText(text, { fields });
      assert.deepEqual(documents.map((d) => [d.name, d.sourceType, d.kind]), [['Pasted text', 'paste', 'table']]);
      assert.deepEqual(people, expected);
    }
  });

  it('reads pasted spreadsheet cells as a table, and a pasted two-column form as one person', async () => {
    const cells = 'Full name\tEmail\tPhone\nAda Obi\tada@example.com\t0803 123 4567\nBola Ade\tbola@example.com\t0802 111 2222';
    const form = 'Name:\tAda Obi\nEmail:\tada@example.com\nPhone:\t0803 123 4567';
    assert.deepEqual((await extractText(cells, { fields })).people, expected);
    assert.deepEqual((await extractText(form, { fields })).people, [expected[0]]);
  });

  it('keeps pasted forms and prose as text, even with commas or tabs on every line', async () => {
    const texts = [
      'Name: Ada Obi\tAge: 32\nEmail: ada@example.com\tPhone: 0803 123 4567',
      'Address: 12 Allen Avenue, Ikeja\nNext of Kin: Mary Okafor (Mother), 0803 000 1111',
      'I met Ada Obi, Bola Ade and Chi Eze yesterday.\nAda, who lives in Ikeja, said hi.',
    ];
    for (const text of texts) {
      const { documents } = await extractText(text);
      assert.deepEqual(documents.map((d) => d.kind), ['text'], text);
    }
  });

  it('reads CSV without an extension as a table, but a .txt name wins over a guess', async () => {
    const csv = 'Ada Obi,ada@example.com,0803 123 4567\nBola Ade,bola@example.com,0802 111 2222\n';
    const { documents, records } = await extractFiles([file('export', csv), file('notes.txt', csv)], { fields });
    assert.deepEqual(documents.map((d) => [d.kind, d.note]), [
      ['table', 'Recognised from its content as CSV / TSV.'],
      ['text', null],
    ]);
    assert.deepEqual(records.filter((r) => r.documentId === 'd1').map(simplify), expected);
  });

  it('reads Word and Excel files without an extension', async () => {
    const word = await Packer.toBuffer(
      new Document({ sections: [{ children: [new Paragraph('Full Name: Ada Obi'), new Paragraph('Email: ada@example.com')] }] }),
    );
    const excel = await writeExcelFile([{ sheet: 'People', data: [['Name', 'Email'], ['Bola Ade', 'bola@example.com']] }]).toBuffer();
    const { documents, people } = await extractFiles([file('letter', word), file('sheet', excel)], { fields: ['fullName', 'email'] });
    assert.deepEqual(documents.map((d) => [d.sourceType, d.status, d.note]), [
      ['docx', 'ok', 'Recognised from its content as Word (.docx).'],
      ['xlsx', 'ok', 'Recognised from its content as Excel (.xlsx).'],
    ]);
    assert.deepEqual(people, [{ fullName: 'Ada Obi', email: 'ada@example.com' }, { fullName: 'Bola Ade', email: 'bola@example.com' }]);
  });
});
