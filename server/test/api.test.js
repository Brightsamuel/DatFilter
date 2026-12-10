import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp, isLoopback } from '../src/app.js';
import { BUILTIN_FIELDS } from '../src/fields/builtins.js';
import { stubBrowser, TODAY } from './helpers.js';

let server;
let base;

before(async () => {
  delete process.env.ANTHROPIC_API_KEY; // these tests expect AI mode to be off
  server = createApp({ today: TODAY, browser: stubBrowser() }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

/** Build the multipart body the Vue app sends. */
function form(payload, files = []) {
  const body = new FormData();
  body.set('payload', typeof payload === 'string' ? payload : JSON.stringify(payload));
  for (const file of files) body.append('files', new Blob([file.content], { type: file.type ?? '' }), file.name);
  return body;
}

async function extract(payload, files) {
  const res = await fetch(`${base}/api/extract`, { method: 'POST', body: form(payload, files) });
  return { status: res.status, body: await res.json() };
}

describe('GET /api/meta', () => {
  it('describes fields, presets, sources and AI availability', async () => {
    const res = await fetch(`${base}/api/meta`);
    assert.equal(res.status, 200);
    const meta = await res.json();
    assert.equal(meta.fields.length, BUILTIN_FIELDS.length);
    assert.ok(meta.fields.every((f) => f.key && f.label && f.group && Array.isArray(f.aliases)));
    assert.deepEqual(meta.presets.find((p) => p.id === 'basic').fields, ['fullName', 'email', 'phone', 'age']);
    assert.equal(meta.defaultPreset, 'basic');
    assert.equal(meta.ai.available, false);
    assert.equal(meta.browser.state, 'missing');
    assert.ok(meta.sources.some((s) => s.id === 'text'));
  });
});

describe('the browser engine', () => {
  /** A browser engine that goes from 'missing' to 'installing' when set up. */
  function fakeEngine() {
    let state = 'missing';
    const engine = {
      setups: 0,
      status: () => ({
        state, engine: 'Chrome', downloadMB: 13, browserDownload: false,
        step: state === 'installing' ? 'Downloading the browser engine (about 13 MB)…' : '', message: '', extra: 'not sent',
      }),
      startSetup() {
        engine.setups += 1;
        state = 'installing';
      },
      render: async () => assert.fail('not used here'),
    };
    return engine;
  }

  async function withApp(engine, use) {
    const other = createApp({ today: TODAY, browser: engine }).listen(0, '127.0.0.1');
    await once(other, 'listening');
    try {
      return await use(`http://127.0.0.1:${other.address().port}`);
    } finally {
      other.close();
    }
  }

  it('is set up only when asked in JSON, and reports how it’s going', async () => {
    const engine = fakeEngine();
    await withApp(engine, async (url) => {
      assert.equal((await (await fetch(`${url}/api/meta`)).json()).browser.state, 'missing');

      // What another website could send without the browser asking this server first.
      for (const body of [new URLSearchParams({ go: '1' }), 'go', form({})]) {
        const res = await fetch(`${url}/api/browser/setup`, { method: 'POST', body });
        assert.equal(res.status, 415);
      }
      assert.equal(engine.setups, 0);

      const res = await fetch(`${url}/api/browser/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.equal(res.status, 202);
      assert.equal(engine.setups, 1);
      const status = await (await fetch(`${url}/api/browser`)).json();
      assert.deepEqual(status, {
        state: 'installing', engine: 'Chrome', downloadMB: 13, browserDownload: false,
        step: 'Downloading the browser engine (about 13 MB)…', message: '',
      });
    });
  });

  it('can be set up only from this computer', () => {
    for (const address of ['127.0.0.1', '127.0.0.2', '::1', '::ffff:127.0.0.1']) assert.ok(isLoopback(address), address);
    for (const address of ['192.168.1.5', '::ffff:192.168.1.5', '10.0.0.1', 'fe80::1', '', undefined]) assert.ok(!isLoopback(address), address);
  });
});

describe('POST /api/extract', () => {
  it('extracts from pasted text', async () => {
    const { status, body } = await extract({ text: 'Name: Ada Obi\nEmail: ada@example.com', fields: ['fullName', 'email'] });
    assert.equal(status, 200);
    assert.equal(body.records.length, 1);
    assert.equal(body.records[0].values.email.value, 'ada@example.com');
    assert.equal(body.records[0].id, 'd1-r1');
    assert.equal(body.documents[0].status, 'ok');
    assert.equal(body.documents[0].recordCount, 1);
    assert.equal(body.stats.mode, 'rules');
  });

  it('reads uploaded files and keeps non-English file names', async () => {
    const { body } = await extract({ fields: ['fullName'] }, [
      { name: 'Adébáyọ̀ bio.txt', content: 'Name: Adebayo Ogunlesi', type: 'text/plain' },
    ]);
    assert.equal(body.documents[0].name, 'Adébáyọ̀ bio.txt');
    assert.equal(body.records[0].values.fullName.value, 'Adebayo Ogunlesi');
  });

  it('reads unknown text-based files as text and reports unreadable ones', async () => {
    const { status, body } = await extract({ fields: ['email'] }, [
      { name: 'contacts.weird', content: 'Email: musa@example.com' },
      { name: 'photo.xyz', content: new Uint8Array([0, 1, 2, 3, 4, 5, 0, 0, 7, 8, 0, 1]) },
    ]);
    assert.equal(status, 200);
    assert.equal(body.documents[0].status, 'ok');
    assert.equal(body.documents[0].note, 'Read as plain text.');
    assert.equal(body.records[0].values.email.value, 'musa@example.com');
    assert.equal(body.documents[1].status, 'unsupported');
    assert.match(body.documents[1].message, /Can't read \.xyz file/);
  });

  it('takes files, links and pasted text together; one bad input never fails the rest', async () => {
    const { status, body } = await extract(
      { text: 'Name: Chi Eze\nEmail: chi@example.com', urls: ['http://192.168.0.10/staff.html'], fields: ['fullName', 'email'] },
      [
        { name: 'staff.csv', content: 'Name,Email\nAda Obi,ada@example.com\nBola Ade,bola@example.com\n', type: 'text/csv' },
        { name: 'broken.pdf', content: '%PDF-1.7 this is not really a PDF', type: 'application/pdf' },
      ],
    );
    assert.equal(status, 200);
    assert.deepEqual(body.documents.map((d) => [d.name, d.status, d.recordCount]), [
      ['staff.csv', 'ok', 2],
      ['broken.pdf', 'error', 0],
      ['http://192.168.0.10/staff.html', 'error', 0],
      ['Pasted text', 'ok', 1],
    ]);
    assert.match(body.documents[1].message, /Couldn't read this file/);
    assert.equal(body.documents[2].url, 'http://192.168.0.10/staff.html');
    assert.match(body.documents[2].message, /private network/);
    assert.deepEqual(body.records.map((r) => r.values.fullName.value), ['Ada Obi', 'Bola Ade', 'Chi Eze']);
    assert.equal(body.stats.records, 3);
  });

  it('refuses files over the size limit with 413', async () => {
    const { status, body } = await extract({ fields: ['email'] }, [
      { name: 'big.txt', content: new Uint8Array(20 * 1024 * 1024 + 1) },
    ]);
    assert.equal(status, 413);
    assert.match(body.error, /20 MB/);
  });

  it('rejects bad requests with a clear message', async () => {
    const cases = [
      [{ text: 'Name: A B', fields: [] }, /Select at least one field/],
      [{ fields: ['fullName'] }, /Add at least one file/],
      ['{not json', /not valid JSON/],
      [{ text: 'x', fields: ['nope'] }, /Unknown field/],
      [{ text: 'x', fields: ['fullName'], options: { mode: 'ai' } }, /AI mode is not set up/],
      [{ text: 'x', fields: ['fullName'], options: { dateOrder: 'YMD' } }, /must be one of/],
      [{ text: 'x', fields: ['fullName'], options: { followLinks: 'yes' } }, /"followLinks" must be true or false/],
    ];
    for (const [payload, message] of cases) {
      const { status, body } = await extract(payload);
      assert.equal(status, 400, `expected 400 for ${JSON.stringify(payload)}`);
      assert.match(body.error, message);
    }
  });

  it('answers unknown API paths with 404', async () => {
    const res = await fetch(`${base}/api/nope`);
    assert.equal(res.status, 404);
  });
});

describe('the address of the server itself', () => {
  /** Start an app with these options, fetch a path, and stop it again. */
  async function visit(options, path = '/') {
    const app = createApp({ today: TODAY }, options);
    const other = app.listen(0, '127.0.0.1');
    await once(other, 'listening');
    try {
      const res = await fetch(`http://127.0.0.1:${other.address().port}${path}`);
      return { status: res.status, type: res.headers.get('content-type'), text: await res.text(), servesClient: app.locals.servesClient };
    } finally {
      other.close();
    }
  }

  it('serves the built app, and its index.html for any page (npm start)', async () => {
    const clientDir = await mkdtemp(join(tmpdir(), 'datfilter-build-'));
    try {
      await writeFile(join(clientDir, 'index.html'), '<!DOCTYPE html><title>DatFilter</title>');
      for (const path of ['/', '/some/page']) {
        const page = await visit({ clientDir }, path);
        assert.equal(page.status, 200);
        assert.match(page.text, /<title>DatFilter<\/title>/);
        assert.equal(page.servesClient, true);
      }
    } finally {
      await rm(clientDir, { recursive: true, force: true });
    }
  });

  it('says to build the app first when there is no build', async () => {
    const page = await visit({ clientDir: join(tmpdir(), 'datfilter-no-such-build') });
    assert.equal(page.status, 200);
    assert.match(page.type, /^text\/plain/);
    assert.match(page.text, /isn’t built yet. Run “npm run build”/);
    assert.equal(page.servesClient, false);
  });

  it('points to Vite during npm run dev, even when an old build exists', async () => {
    const page = await visit({ serveClient: false });
    assert.match(page.text, /the app is at http:\/\/localhost:5173/);
    assert.equal(page.servesClient, false);
    assert.equal((await visit({ serveClient: false }, '/api/meta')).status, 200, 'the API still answers');
  });
});
