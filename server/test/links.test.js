import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageLinks } from '../src/sources/links.js';
import { extractUrls, stubBrowser } from './helpers.js';

const fields = ['fullName', 'email'];
const html = (body) => () => new Response(`<!DOCTYPE html><html><body>${body}</body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const plain = (body, status = 200, statusText = '') => () => new Response(body, { status, statusText, headers: { 'content-type': 'text/plain' } });
const redirect = (location) => () => new Response(null, { status: 302, headers: { location } });
const person = (name, email) => html(`<h1>${name}</h1><p>Name: ${name}</p><p>Email: ${email}</p>`);

/**
 * A fake web: `pages` by address (or a function for any other address), every request in
 * order, and a clock that moves only when DatFilter pauses, so the pauses take no time.
 */
function fakeWeb(pages, more = () => null) {
  const clock = { now: 0 };
  const requests = [];
  const pauses = [];
  const deps = {
    async fetch(url) {
      requests.push({ url, at: clock.now });
      const page = pages[url] ?? more(url); // a function that makes the answer, or 'offline'
      if (page === 'offline') throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
      return page ? page() : new Response('Not here', { status: 404, statusText: 'Not Found' });
    },
    now: () => clock.now,
    async sleep(ms) {
      pauses.push(ms);
      clock.now += ms;
    },
  };
  return { deps, requests, pauses, asked: () => requests.map((r) => r.url) };
}

const follow = (urls, web, extra = {}) => extractUrls(urls, { fields, followLinks: true, deps: { ...web.deps, ...extra } });
const named = (documents) => documents.map((d) => [d.name, d.status, d.linkedFrom]);

describe('finding the links in a page', () => {
  it('lists the page’s own links first, then its menus, and leaves out what holds no people', () => {
    const page = `<html><head><base href="https://example.com/staff/"></head><body>
      <header><a href="/about">About</a> <a href="ada">Ada</a></header>
      <main>
        <a href="ada">Ada</a> <a href="ada#bio">Ada’s story</a> <a href="https://example.com/staff/bola">Bola</a>
        <a href="#top">Top</a> <a href="">This page</a>
        <a href="mailto:hr@example.com">Mail</a> <a href="tel:+2348031234567">Call</a> <a href="javascript:void(0)">Menu</a>
        <a href="photo.JPG">Photo</a> <a href="site.css">Style</a> <a href="all.zip">Download</a> <a href="intro.mp4">Video</a>
        <a href="cvs.pdf">CVs</a> <a href="chi" rel="nofollow">Chi</a>
        <a href="https://other.example/dan">Dan</a> <a href="https://me:secret@example.com/x">Mine</a> <a href="http://[bad">Broken</a>
        <map><area href="map-room" alt="Room"></map>
      </main>
      <footer><a href="/privacy">Privacy</a></footer></body></html>`;
    assert.deepEqual(pageLinks(page, 'https://example.com/staff/'), [
      'https://example.com/staff/ada',
      'https://example.com/staff/bola',
      'https://example.com/staff/cvs.pdf',
      'https://other.example/dan',
      'https://example.com/staff/map-room',
      'https://example.com/about',
      'https://example.com/privacy',
    ]);
  });
});

describe('following links', () => {
  const team = html(`
    <nav><a href="/about">About us</a></nav>
    <h1>Our team</h1>
    <ul>
      <li><a href="/people/ada">Ada</a></li><li><a href="/people/bola">Bola</a></li><li><a href="/private/chi">Chi</a></li>
      <li><a href="https://other.example/dan">Dan</a></li><li><a href="/people/eve" rel="nofollow">Eve</a></li>
      <li><a href="/people/ada#contact">Ada again</a></li><li><a href="/team-photo.jpg">Photo</a></li>
    </ul>`);
  const site = {
    'https://example.com/team': team,
    'https://example.com/robots.txt': plain('User-agent: *\nDisallow: /private/\nCrawl-delay: 2\n'),
    'https://example.com/people/ada': html('<p>Name: Ada Obi</p><p>Email: ada@example.com</p><a href="/people/frank">Frank</a>'),
    'https://example.com/people/bola': person('Bola Ade', 'bola@example.com'),
    'https://example.com/about': html('<p>We are a small team.</p>'),
    'https://example.com/people/frank': person('Frank Udo', 'frank@example.com'),
  };

  it('reads the pages a link leads to, on the same site, one level deep, as robots.txt allows', async () => {
    const web = fakeWeb(site);
    const { documents, people } = await follow(['https://example.com/team'], web);
    assert.deepEqual(people, [
      { fullName: 'Ada Obi', email: 'ada@example.com' },
      { fullName: 'Bola Ade', email: 'bola@example.com' },
    ]);
    const from = 'https://example.com/team';
    assert.deepEqual(named(documents), [
      ['example.com/team', 'ok', null],
      ['example.com/people/ada', 'ok', from],
      ['example.com/people/bola', 'ok', from],
      ['example.com/about', 'ok', from],
    ]);
    assert.equal(documents[0].note, 'Followed 3 links on this site. 1 link wasn’t read because the site asks robots not to.');
    // robots.txt once, then one page at a time, 2 s apart as its Crawl-delay asks; never Frank (two levels down).
    assert.deepEqual(web.requests, [
      { url: 'https://example.com/team', at: 0 },
      { url: 'https://example.com/robots.txt', at: 0 },
      { url: 'https://example.com/people/ada', at: 2000 },
      { url: 'https://example.com/people/bola', at: 4000 },
      { url: 'https://example.com/about', at: 6000 },
    ]);
  });

  it('is off unless asked for', async () => {
    const web = fakeWeb(site);
    const { documents } = await extractUrls(['https://example.com/team'], { fields, deps: web.deps });
    assert.deepEqual(web.asked(), ['https://example.com/team']);
    assert.deepEqual(named(documents), [['example.com/team', 'ok', null]]);
    assert.equal(documents[0].note, null);
  });

  it('reads everything when there’s no robots.txt, and nothing when it can’t be read', async () => {
    const start = {
      'https://example.com/staff': html('<p>See <a href="/people/ada">her profile</a> or <a href="/staff.csv">the whole list</a>.</p>'),
      'https://example.com/people/ada': site['https://example.com/people/ada'],
      'https://example.com/staff.csv': () => new Response('Name,Email\nBola Ade,bola@example.com\n', { headers: { 'content-type': 'text/csv' } }),
    };
    const missing = fakeWeb(start);
    const read = await follow(['https://example.com/staff'], missing);
    assert.equal(read.documents[0].note, 'Followed 2 links on this site.');
    assert.deepEqual(read.people.map((p) => p.fullName), ['Ada Obi', 'Bola Ade']);
    assert.deepEqual(missing.pauses, [1000, 1000]);

    for (const [robots, reason] of [
      [plain('Down for maintenance', 503, 'Service Unavailable'), 'the site answered “503 Service Unavailable”'],
      ['offline', 'couldn’t download it (ECONNREFUSED)'],
    ]) {
      const web = fakeWeb({ ...start, 'https://example.com/robots.txt': robots });
      const { documents } = await follow(['https://example.com/staff'], web);
      assert.equal(
        documents[0].note,
        `2 links on this site weren’t read because the site’s robots.txt couldn’t be read (${reason}), so robots should stay away.`,
      );
      assert.deepEqual(web.asked(), ['https://example.com/staff', 'https://example.com/robots.txt']);
    }
  });

  it('obeys rules written for DatFilter, and says when there’s nothing to follow', async () => {
    const web = fakeWeb({
      'https://example.com/staff': html('<a href="/people/ada">Ada</a> <a href="https://other.example/">Partner</a>'),
      'https://example.com/robots.txt': plain('User-agent: *\nAllow: /\n\nUser-agent: DatFilter\nDisallow: /people/\n'),
      'https://example.com/lonely': html('<p>Name: Ada Obi</p><a href="https://other.example/">Partner</a>'),
    });
    const { documents } = await follow(['https://example.com/staff', 'https://example.com/lonely'], web);
    assert.equal(documents[0].note, '1 link on this site wasn’t read because the site asks robots not to.');
    assert.equal(documents[1].note, 'It links to no other pages on this site.');
    assert.ok(!web.asked().includes('https://example.com/people/ada'));
  });

  it('stops at 30 pages per link', async () => {
    const links = Array.from({ length: 35 }, (_, i) => `<a href="/p/${i + 1}">Person ${i + 1}</a>`).join(' ');
    const web = fakeWeb({ 'https://example.com/all': html(links) }, (url) => (/\/p\/\d+$/.test(url) ? html('<p>Hello</p>') : null));
    const { documents } = await follow(['https://example.com/all'], web);
    assert.equal(documents.filter((d) => d.linkedFrom).length, 30);
    assert.equal(documents[0].note, 'Followed 30 links on this site. 5 more links weren’t read because the limit is 30 pages per link.');
    assert.ok(!web.asked().includes('https://example.com/p/31'));
  });

  it('stops after 2 minutes, and waits at most 10 s between pages', async () => {
    const links = Array.from({ length: 20 }, (_, i) => `<a href="/p/${i + 1}">Person ${i + 1}</a>`).join(' ');
    const web = fakeWeb(
      { 'https://example.com/all': html(links), 'https://example.com/robots.txt': plain('User-agent: *\nCrawl-delay: 60\n') },
      (url) => (/\/p\/\d+$/.test(url) ? html('<p>Hello</p>') : null),
    );
    const { documents } = await follow(['https://example.com/all'], web);
    // A page every 10 s: at 10, 20 … 110 s. The next would be at 120 s, when time is up.
    assert.equal(documents.filter((d) => d.linkedFrom).length, 11);
    assert.ok(web.pauses.every((ms) => ms === 10_000));
    assert.equal(documents[0].note, 'Followed 11 links on this site. 9 more links weren’t read because following links stops after 2 minutes.');
  });

  it('never reads a page twice in one run, and shares one site’s turns between links', async () => {
    const web = fakeWeb({
      ...site,
      'https://www.example.com/staff': html('<a href="https://example.com/people/bola">Bola</a> <a href="https://example.com/team">Team</a>'),
    });
    const urls = ['https://example.com/team', 'https://example.com/people/ada', 'https://www.example.com/staff'];
    const { documents } = await follow(urls, web);
    const asked = web.asked();
    for (const url of ['https://example.com/team', 'https://example.com/people/ada', 'https://example.com/people/bola']) {
      assert.equal(asked.filter((u) => u === url).length, 1, url);
    }
    assert.equal(documents.filter((d) => d.name === 'example.com/people/bola').length, 1);
    // Requests for followed pages (not the links typed in, nor robots.txt) are at least 2 s apart.
    const followed = web.requests.filter((r) => r.at > 0).map((r) => r.at);
    assert.ok(followed.every((at, i) => i === 0 || at - followed[i - 1] >= 2000), followed.join(', '));
  });

  it('keeps redirects on the site, inside robots.txt, and away from this computer', async () => {
    const web = fakeWeb({
      'https://example.com/staff': html(`<p>Pages: <a href="/moved">one that moved</a>, <a href="/sneaky">a sneaky one</a>,
        <a href="/hidden">a hidden one</a> and <a href="http://example.com/people/ada">a profile</a>.</p>`),
      'https://example.com/robots.txt': plain('User-agent: *\nDisallow: /private/\n'),
      'https://example.com/moved': redirect('https://other.example/people'),
      'https://example.com/sneaky': redirect('http://127.0.0.1:3001/api/meta'),
      'https://example.com/hidden': redirect('/private/list'),
      'http://example.com/people/ada': redirect('https://example.com/people/ada'),
      'https://example.com/people/ada': site['https://example.com/people/ada'],
    });
    const { documents, people } = await follow(['https://example.com/staff'], web);
    assert.deepEqual(
      documents.slice(1).map((d) => [d.status, d.message]),
      [
        ['error', 'It leads to another site, so it wasn’t followed.'],
        ['error', 'Links to this computer or to a private network are blocked.'],
        ['error', 'It leads to a page the site asks robots not to read, so it wasn’t read.'],
        ['ok', null],
      ],
    );
    assert.deepEqual(people, [{ fullName: 'Ada Obi', email: 'ada@example.com' }]);
    const asked = web.asked();
    assert.ok(!asked.some((u) => /other\.example|127\.0\.0\.1|\/private\//.test(u)), asked.join('\n'));
    assert.ok(asked.includes('http://example.com/robots.txt'), 'the http:// pages’ own robots.txt was read too');
  });

  it('refuses names that lead to this computer, for every link', async () => {
    const web = fakeWeb({ 'https://localtest.me/': html('<p>Name: Ada Obi</p>') });
    const lookup = async (host) => [{ address: host === 'localtest.me' ? '127.0.0.1' : '93.184.215.14' }];
    const { documents } = await follow(['https://localtest.me/'], web, { lookup });
    assert.match(documents[0].message, /leads to this computer or to a private network/);
    assert.deepEqual(web.asked(), []);
  });

  it('stops when the run is cancelled', async () => {
    const cancel = new AbortController();
    const web = fakeWeb({
      ...site,
      'https://example.com/people/ada': () => {
        cancel.abort();
        return site['https://example.com/people/ada']();
      },
    });
    await follow(['https://example.com/team'], web, { signal: cancel.signal });
    assert.equal(web.asked().at(-1), 'https://example.com/people/ada');
  });

  it('takes the links of a page built by JavaScript from the browser’s version of it', async () => {
    const shell = () => new Response('<html><body><div id="root"></div><script src="/app.js"></script></body></html>', {
      headers: { 'content-type': 'text/html' },
    });
    const web = fakeWeb({ ...site, 'https://example.com/team': shell });
    const browser = stubBrowser('ready', async (url) => ({
      html: '<html><body><div id="root"><h1>Our team</h1><a href="/people/bola">Bola</a></div></body></html>',
      finalUrl: url,
    }));
    const { documents, people } = await follow(['https://example.com/team'], web, { browser });
    assert.deepEqual(named(documents), [
      ['example.com/team', 'ok', null],
      ['example.com/people/bola', 'ok', 'https://example.com/team'],
    ]);
    assert.deepEqual(people, [{ fullName: 'Bola Ade', email: 'bola@example.com' }]);
  });
});
