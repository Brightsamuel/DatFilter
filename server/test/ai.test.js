// AI mode, with a stand-in for Anthropic's client: no network, no cost.

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { PDFDocument, rgb } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { buildSchema, createLimiter, describeApiError, fieldsToAsk, findInText, splitText } from '../src/extract/ai.js';
import { runExtraction } from '../src/extract/index.js';
import { resolveFields } from '../src/fields/index.js';
import { simplify, TODAY } from './helpers.js';

const BASIC = ['fullName', 'email', 'phone', 'age'];
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const file = (name, content) => ({ name, buffer: Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8') });

async function scannedPdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]).drawRectangle({ x: 50, y: 50, width: 200, height: 100, color: rgb(0.8, 0.8, 0.8) });
  return Buffer.from(await pdf.save());
}

/**
 * Stands in for `new Anthropic()`. `answer(request, n)` gives the final message
 * for the n-th request (or throws, like the SDK does).
 */
function stubClient(answer) {
  const calls = [];
  const client = {
    beta: {
      messages: {
        stream(request, options) {
          calls.push({ request, options });
          const n = calls.length;
          return { finalMessage: async () => answer(request, n) };
        },
      },
    },
  };
  return { client, calls };
}

/** A normal answer: every key the request asked for, "" unless given. */
function reply(request, people, extra = {}) {
  const keys = request.output_config.format.schema.properties.records.items.required;
  const records = people.map((person) => Object.fromEntries(keys.map((key) => [key, person[key] ?? ''])));
  return {
    model: request.model,
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: JSON.stringify({ records }) }],
    usage: { input_tokens: 100, output_tokens: 50 },
    ...extra,
  };
}

/** The text of a request's document (text documents only). */
const sentText = (request) => request.messages[0].content;

async function runAi({ files = [], text = '', fields = BASIC, customFields = [], recordMode = 'auto', client, signal }) {
  const result = await runExtraction(
    { files, text, urls: [], fields, customFields, options: { mode: 'ai', recordMode, dateOrder: 'DMY' } },
    { today: TODAY, aiClient: client, signal },
  );
  return { ...result, people: result.records.map(simplify) };
}

/** A text longer than one part: Ada at the top, Bayo at the bottom. */
function longText() {
  const filler = Array.from({ length: 700 }, (_, i) => `Note ${i}: ${'x'.repeat(90)}`);
  return ['Name: Ada Obi', 'Email: ada@example.com', ...filler, 'Name: Bayo Ade', 'Email: bayo@example.com'].join('\n');
}

describe('AI mode: what is sent', () => {
  it('asks for the selected fields and the ones they are worked out from, all as required strings', () => {
    const ctx = resolveFields(['fullName', 'age', 'custom_dept'], [{ key: 'custom_dept', label: 'Department' }], []);
    const fields = fieldsToAsk(ctx);
    assert.deepEqual(fields.map((f) => f.key), ['fullName', 'age', 'custom_dept', 'firstName', 'lastName', 'dateOfBirth']);

    const schema = buildSchema(fields);
    const person = schema.properties.records.items;
    assert.deepEqual(person.required, fields.map((f) => f.key));
    assert.ok(Object.values(person.properties).every((p) => p.type === 'string'));
    assert.equal(person.additionalProperties, false);
    assert.equal(schema.additionalProperties, false);
    // No "string or null": the API allows only 16 union types per request.
    assert.doesNotMatch(JSON.stringify(schema), /anyOf|null/);
  });

  it('streams a request with structured output, the configured effort and the refusal fallback', async () => {
    const { client, calls } = stubClient((request) => reply(request, [{ fullName: 'Ada Obi' }]));
    const controller = new AbortController();
    await runAi({ text: 'Name: Ada Obi\nEmail: ada@example.com', client, signal: controller.signal });

    assert.equal(calls.length, 1);
    const { request, options } = calls[0];
    assert.equal(request.model, config.ai.model);
    assert.equal(request.max_tokens, config.ai.maxTokens);
    assert.deepEqual(request.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(request.fallbacks, 'default');
    assert.equal(request.output_config.effort, config.ai.effort);
    assert.equal(request.output_config.format.type, 'json_schema');
    assert.equal('thinking' in request, false, 'thinking is left at the model default');
    assert.match(request.system, /referees/);
    assert.match(request.system, /- email: Email\. Often labelled: e-mail/);
    assert.match(sentText(request), /^Document: Pasted text\n\n<document>\nName: Ada Obi/);
    assert.equal(options.signal, controller.signal, 'Cancel reaches the request');
  });

  it('tells the model about custom fields in the user’s own words', async () => {
    const { client, calls } = stubClient((request) => reply(request, []));
    await runAi({
      text: 'Staff no: AB-123',
      fields: ['custom_staff'],
      customFields: [{ key: 'custom_staff', label: 'Staff number', keywords: ['staff no'], pattern: '[A-Z]{2}-\\d+', description: 'The ID on the staff card.' }],
      client,
    });
    assert.match(
      calls[0].request.system,
      /- custom_staff: Staff number\. The ID on the staff card\. Often labelled: staff no\. Values match this regular expression: \[A-Z\]\{2\}-\\d\+/,
    );
  });

  it('sends photos as images and scanned PDFs as documents', async () => {
    const { client, calls } = stubClient((request) => reply(request, [{ fullName: 'Ada Obi' }]));
    const { documents } = await runAi({ files: [file('photo.png', png), file('scan.pdf', await scannedPdf())], client });

    const blocks = calls.map((call) => call.request.messages[0].content[0]);
    assert.deepEqual(
      blocks.map((b) => [b.type, b.source.type, b.source.media_type]).sort(),
      [['document', 'base64', 'application/pdf'], ['image', 'base64', 'image/png']],
    );
    assert.equal(blocks.find((b) => b.type === 'image').source.data, png.toString('base64'));
    assert.deepEqual(documents.map((d) => d.status), ['ok', 'ok']);
    assert.match(documents[1].note, /probably a scan\. Read by AI\.$/);
  });

  it('keeps reading tables by their columns, and leaves AI alone in rules mode', async () => {
    const { client, calls } = stubClient(() => assert.fail('no request expected'));
    const { people } = await runAi({ files: [file('list.csv', 'Name,Email\nAda Obi,ada@example.com')], fields: ['fullName', 'email'], client });
    assert.deepEqual(people, [{ fullName: 'Ada Obi', email: 'ada@example.com' }]);

    await runExtraction(
      { files: [], text: 'Name: Ada Obi', urls: [], fields: BASIC, customFields: [], options: { mode: 'rules', recordMode: 'auto', dateOrder: 'DMY' } },
      { today: TODAY, aiClient: client },
    );
    assert.equal(calls.length, 0);
  });
});

describe('AI mode: reading the answer', () => {
  const form = 'Applicant: MRS ADA OBI\nPhone: 0803 123 4567\nBorn: 12/03/1990\nGender: f';

  it('tidies values like the rules do, and works out the age from the date of birth', async () => {
    const { client, calls } = stubClient((request) =>
      reply(request, [{ fullName: 'MRS ADA OBI', phone: '0803 123 4567', dateOfBirth: '12/03/1990', gender: 'f' }]),
    );
    const { records, people } = await runAi({ text: form, fields: ['fullName', 'phone', 'age', 'gender'], client });

    // Age wasn't written, so the model was asked for the date of birth too.
    assert.ok(calls[0].request.output_config.format.schema.properties.records.items.required.includes('dateOfBirth'));
    assert.deepEqual(people, [{ fullName: 'Ada Obi', phone: '08031234567', age: 36, gender: 'Female' }]);

    const { values, location } = records[0];
    assert.deepEqual(
      [values.fullName.method, values.fullName.confidence, values.fullName.snippet],
      ['ai', 'high', 'Applicant: MRS ADA OBI'],
    );
    assert.equal(values.age.method, 'derived');
    assert.equal(location, 'lines 1–2');
  });

  it('is less sure of values that aren’t written word for word, and of anything read from an image', async () => {
    const { client } = stubClient((request) => reply(request, [{ fullName: 'Adaeze Obi', email: 'ada@example.com' }]));
    const text = await runAi({ text: 'Name: Ada Obi\nE-mail: ADA@example.com', client });
    assert.deepEqual(
      [text.records[0].values.fullName.confidence, text.records[0].values.email.confidence],
      ['medium', 'high'],
      'case and spacing don’t matter',
    );

    const image = await runAi({ files: [file('photo.png', png)], client });
    assert.deepEqual(Object.values(image.records[0].values).map((v) => v.confidence), ['medium', 'medium']);
    assert.equal(image.records[0].location, '');
  });

  it('leaves out people with nothing in the selected fields', async () => {
    const { client } = stubClient((request) => reply(request, [{}, { dateOfBirth: '' }, { email: 'ada@example.com' }]));
    const { people, documents } = await runAi({ text: 'Contact ada@example.com', client });
    assert.deepEqual(people, [{ email: 'ada@example.com' }]);
    assert.equal(documents[0].recordCount, 1);
  });

  it('numbers the people of an image, which has no lines to point at', async () => {
    const { client } = stubClient((request) => reply(request, [{ fullName: 'Ada Obi' }, { fullName: 'Bayo Ade' }]));
    const { records } = await runAi({ files: [file('group.png', png)], client });
    assert.deepEqual(records.map((r) => r.location), ['person 1', 'person 2']);
  });

  it('sends a long text in parts, and puts “one person per document” back together', async () => {
    const answer = (request) => {
      const text = sentText(request);
      return reply(request, [
        text.includes('Ada Obi') ? { fullName: 'Ada Obi', email: 'ada@example.com' } : { fullName: 'Bayo Ade', email: 'bayo@example.com' },
      ]);
    };
    const auto = stubClient(answer);
    const many = await runAi({ text: longText(), fields: ['fullName', 'email'], client: auto.client });
    assert.equal(auto.calls.length, 2);
    assert.match(sentText(auto.calls[1].request), /This is part 2 of 2 of a long document/);
    assert.ok(auto.calls.every((call) => sentText(call.request).length < config.ai.chunkChars + 500));
    assert.deepEqual(many.people.map((p) => p.fullName), ['Ada Obi', 'Bayo Ade']);
    assert.equal(many.records[1].location, 'lines 703–704', 'line numbers count from the top of the whole text');
    assert.equal(many.documents[0].note, 'Read by AI in 2 parts.');

    const single = stubClient(answer);
    const one = await runAi({ text: longText(), fields: ['fullName', 'email'], recordMode: 'single', client: single.client });
    assert.match(single.calls[0].request.system, /about one person: return at most one record/);
    assert.deepEqual(one.people, [{ fullName: 'Ada Obi', email: 'ada@example.com' }]);
  });
});

describe('AI mode: when things go wrong', () => {
  it('marks a document Claude declined, and says whether the fallback model declined too', async () => {
    const refusal = { stop_reason: 'refusal', stop_details: { type: 'refusal', category: null }, content: [] };
    const declined = await runAi({ text: 'Name: Ada Obi', client: stubClient(() => refusal).client });
    assert.deepEqual([declined.documents[0].status, declined.documents[0].message], ['declined', 'Claude declined to read this document.']);
    assert.equal(declined.records.length, 0);

    const both = {
      ...refusal,
      content: [{ type: 'fallback', from: { model: config.ai.model }, to: { model: 'claude-opus-4-8' } }],
    };
    const chain = await runAi({ text: 'Name: Ada Obi', client: stubClient(() => both).client });
    assert.match(chain.documents[0].message, /fallback model declined too/);
  });

  it('reads an answer the fallback model finished, and says it did', async () => {
    const { client } = stubClient((request) => {
      const json = JSON.parse(reply(request, [{ fullName: 'Ada Obi' }]).content[0].text);
      const text = JSON.stringify(json);
      return {
        model: 'claude-opus-4-8',
        stop_reason: 'end_turn',
        // Declined part-way: the first model's text, the switch, then the rest.
        content: [
          { type: 'text', text: text.slice(0, 12) },
          { type: 'fallback', from: { model: request.model }, to: { model: 'claude-opus-4-8' } },
          { type: 'text', text: text.slice(12) },
        ],
        usage: { iterations: [{ type: 'message' }, { type: 'fallback_message' }] },
      };
    });
    const { people, documents } = await runAi({ text: 'Name: Ada Obi', client });
    assert.deepEqual(people, [{ fullName: 'Ada Obi' }]);
    assert.match(documents[0].note, /Anthropic’s fallback model \(claude-opus-4-8\) read it/);
  });

  it('splits a part whose answer didn’t fit and asks again', async () => {
    const { client, calls } = stubClient((request, n) => {
      if (n === 1) return { model: request.model, stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"records":[{"fu' }] };
      const name = sentText(request).includes('Ada') ? 'Ada Obi' : 'Bayo Ade';
      return reply(request, [{ fullName: name }]);
    });
    const { people, records } = await runAi({ text: 'Name: Ada Obi\n\nName: Bayo Ade', client });
    assert.equal(calls.length, 3);
    assert.deepEqual(people.map((p) => p.fullName), ['Ada Obi', 'Bayo Ade']);
    assert.deepEqual(records.map((r) => r.location), ['line 1', 'line 3']);

    // An image can't be split.
    const tooBig = await runAi({
      files: [file('crowd.png', png)],
      client: stubClient((request) => ({ model: request.model, stop_reason: 'max_tokens', content: [] })).client,
    });
    assert.deepEqual([tooBig.documents[0].status, tooBig.documents[0].message], ['error', 'Too many people for one AI answer.']);
  });

  it('turns the SDK’s errors into plain words', async () => {
    const apiError = (status, message) =>
      Anthropic.APIError.generate(status, { type: 'error', error: { type: 'x', message } }, message, new Headers());

    const { documents } = await runAi({ text: 'Name: Ada Obi', client: stubClient(() => { throw apiError(401, 'invalid x-api-key'); }).client });
    assert.deepEqual([documents[0].status, documents[0].message], ['error', 'Anthropic’s API didn’t accept the API key. Check ANTHROPIC_API_KEY in server/.env.']);

    assert.match(describeApiError(apiError(429, 'slow down')), /rate limit/);
    assert.match(describeApiError(apiError(400, 'image exceeds 5 MB maximum')), /didn’t accept the request: image exceeds 5 MB maximum$/);
    assert.match(describeApiError(apiError(529, 'Overloaded')), /having problems \(error 529\)/);
    assert.match(describeApiError(new Anthropic.APIConnectionError({ message: 'offline' })), /internet connection/);
    assert.equal(describeApiError(new TypeError('a bug')), null);
  });

  it('keeps the parts that worked when another part fails', async () => {
    const { client } = stubClient((request, n) => {
      if (n === 2) throw Anthropic.APIError.generate(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 'Overloaded', new Headers());
      return reply(request, [{ fullName: 'Ada Obi', email: 'ada@example.com' }]);
    });
    const { documents, people } = await runAi({ text: longText(), fields: ['fullName', 'email'], client });
    assert.equal(documents[0].status, 'ok');
    assert.deepEqual(people, [{ fullName: 'Ada Obi', email: 'ada@example.com' }]);
    assert.match(documents[0].message, /^Part 2 of 2 couldn’t be read: Anthropic’s API is having problems/);
  });

  it('reports an answer that isn’t JSON', async () => {
    const { client } = stubClient((request) => ({ model: request.model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'Sorry,' }] }));
    const { documents } = await runAi({ text: 'Name: Ada Obi', client });
    assert.deepEqual([documents[0].status, documents[0].message], ['error', 'The AI’s answer couldn’t be read (it wasn’t valid JSON).']);
  });

  it('never has more than three requests going at once', async () => {
    let running = 0;
    let most = 0;
    const { client, calls } = stubClient(async (request) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return reply(request, [{ fullName: 'Ada Obi' }]);
    });
    const files = Array.from({ length: 7 }, (_, i) => file(`photo${i}.png`, png));
    await runAi({ files, client });
    assert.equal(calls.length, 7);
    assert.equal(most, config.ai.concurrency);
  });

  it('sends nothing once the run is cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const { client, calls } = stubClient(() => assert.fail('no request expected'));
    const { documents } = await runAi({ files: [file('a.png', png), file('b.png', png)], client, signal: controller.signal });
    assert.equal(calls.length, 0);
    assert.deepEqual(documents.map((d) => d.message), ['Cancelled.', 'Cancelled.']);
  });
});

describe('AI mode over HTTP', () => {
  // Each test file runs in its own process, so this key doesn't reach the other tests.
  const savedKey = process.env.ANTHROPIC_API_KEY;
  before(() => {
    process.env.ANTHROPIC_API_KEY = 'test-key-never-sent';
  });
  after(() => {
    if (savedKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = savedKey;
  });

  async function serve(client) {
    const server = createApp({ today: TODAY, aiClient: client }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    return { server, base: `http://127.0.0.1:${server.address().port}` };
  }

  const aiForm = (text) => {
    const body = new FormData();
    body.set('payload', JSON.stringify({ text, fields: ['fullName'], options: { mode: 'ai' } }));
    return body;
  };

  it('offers AI mode when a key is set, and runs it', async () => {
    const { server, base } = await serve(stubClient((request) => reply(request, [{ fullName: 'Ada Obi' }])).client);
    try {
      const meta = await (await fetch(`${base}/api/meta`)).json();
      assert.deepEqual(meta.ai, { available: true, model: config.ai.model });
      const res = await fetch(`${base}/api/extract`, { method: 'POST', body: aiForm('Name: Ada Obi') });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.stats.mode, 'ai');
      assert.deepEqual(body.records.map(simplify), [{ fullName: 'Ada Obi' }]);
    } finally {
      server.close();
    }
  });

  it('stops the AI request when the browser cancels', async () => {
    let started;
    let stopped;
    const requestStarted = new Promise((resolve) => (started = resolve));
    const requestStopped = new Promise((resolve) => (stopped = resolve));
    // A request that only ends when it is aborted.
    const client = {
      beta: {
        messages: {
          stream(request, { signal }) {
            started();
            return {
              finalMessage: () =>
                new Promise((resolve, reject) => {
                  signal.addEventListener('abort', () => {
                    stopped();
                    reject(new Anthropic.APIUserAbortError());
                  });
                }),
            };
          },
        },
      },
    };
    const { server, base } = await serve(client);
    try {
      const browser = new AbortController();
      const request = fetch(`${base}/api/extract`, { method: 'POST', body: aiForm('Name: Ada Obi'), signal: browser.signal });
      await requestStarted;
      browser.abort(); // the Cancel button
      await assert.rejects(request, { name: 'AbortError' });
      // The server should pass the cancel on to the AI request.
      const giveUp = new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('The AI request was not stopped.')), 3000).unref();
      });
      await Promise.race([requestStopped, giveUp]);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe('AI mode: helpers', () => {
  it('splits text at line ends, keeps every character, and counts lines from the top', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `line ${i} ${'y'.repeat(i % 7)}`);
    const text = lines.join('\n');
    const parts = splitText(text, 100);
    assert.ok(parts.length > 3);
    assert.ok(parts.every((p) => p.text.length <= 100));
    assert.equal(parts.map((p) => p.text).join('\n'), text);
    parts.forEach((p) => assert.equal(p.text.split('\n')[0], lines[p.firstLine]));

    const huge = splitText(`short\n${'word '.repeat(50)}`, 60);
    assert.ok(huge.every((p) => p.text.length <= 60));
    assert.equal(huge.map((p) => p.text).join('').replace(/\s/g, ''), `short${'word'.repeat(50)}`);
  });

  it('finds a value however it is spaced or capitalised', () => {
    assert.equal(findInText('Phone:  0803\n123 4567', '0803 123 4567'), 8);
    assert.equal(findInText('Name: ADA OBI', 'Ada Obi'), 6);
    assert.equal(findInText('Name: Ada (Obi)', 'Ada (Obi)'), 6, 'brackets are matched literally');
    assert.equal(findInText('Name: Ada', 'Bayo'), -1);
  });

  it('limits how many tasks run at once', async () => {
    const limit = createLimiter(2);
    let running = 0;
    let most = 0;
    const task = async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running -= 1;
    };
    await Promise.all(Array.from({ length: 6 }, () => limit(task)));
    assert.equal(most, 2);
  });
});
