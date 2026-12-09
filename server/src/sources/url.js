// Links: download the page or file, then read it like an uploaded file.
//
// Safety: only http(s); links to this computer or a private network are
// refused (checked again after every redirect); downloads stop after a time
// limit and a size limit.

import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { config } from '../config.js';
import { failedDocument } from './documents.js';
import { htmlToDocuments } from './html.js';
import { readFile } from './index.js';

export const USER_AGENT = 'Mozilla/5.0 (compatible; DatFilter/1.0)';
const ACCEPT = 'text/html,application/xhtml+xml,application/pdf,application/json,text/csv,text/plain;q=0.9,*/*;q=0.8';

/** IPv4 parts of an IPv4-mapped IPv6 address ("::ffff:7f00:1" -> 127.0.0.1). */
function mappedIPv4(host) {
  const m = /^::ffff:(?:([\d.]+)|([\da-f]{1,4}):([\da-f]{1,4}))$/i.exec(host);
  if (!m) return null;
  if (m[1]) return m[1];
  const hi = Number.parseInt(m[2], 16);
  const lo = Number.parseInt(m[3], 16);
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

function isPrivateAddress(host) {
  const version = isIP(host);
  if (version === 4) {
    const [a, b] = host.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (version === 6) {
    const mapped = mappedIPv4(host);
    if (mapped) return isPrivateAddress(mapped);
    return host === '::' || host === '::1' || /^f[cd]/i.test(host) || /^fe[89ab]/i.test(host);
  }
  return false;
}

/**
 * Is this a link the app may fetch?
 * @returns {{ url: URL } | { error: string }}
 */
export function checkUrl(raw) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    return { error: 'This isn’t a valid link.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'Only http:// and https:// links can be read.' };
  if (url.username || url.password) return { error: 'Links with a user name or password in them can’t be read.' };
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || isPrivateAddress(host)) {
    return { error: 'Links to this computer or to a private network are blocked.' };
  }
  return { url };
}

/**
 * checkUrl, and also where the name points: "localtest.me" is a public name
 * for 127.0.0.1, so a link to it reaches this computer all the same.
 * @param {string} raw
 * @param {(host: string) => Promise<{ address: string }[]>} [lookup] stands in for DNS in tests
 * @returns {Promise<{ url: URL } | { error: string }>}
 */
export async function checkAddress(raw, lookup = (host) => dnsLookup(host, { all: true })) {
  const checked = checkUrl(raw);
  if (checked.error) return checked;
  const host = checked.url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return checked;
  let addresses;
  try {
    addresses = await lookup(host);
  } catch (error) {
    return { error: `Couldn’t find the site (${error?.code ?? 'no address'}).` };
  }
  if (addresses.some(({ address }) => isPrivateAddress(address.toLowerCase()))) {
    return { error: 'This site’s name leads to this computer or to a private network, so it’s blocked.' };
  }
  return checked;
}

/** A readable name that keeps the file extension: "example.com/files/staff.csv". */
function nameFor(url, response) {
  const disposition = response?.headers.get('content-disposition') ?? '';
  const m = /filename\*=(?:UTF-8'')?([^;]+)|filename="?([^";]+)"?/i.exec(disposition);
  if (m) {
    const file = (m[1] ?? m[2]).trim();
    try {
      return decodeURIComponent(file);
    } catch {
      return file;
    }
  }
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep it encoded
  }
  const name = `${url.hostname}${path}`;
  return name.length > 100 ? `…${name.slice(-99)}` : name;
}

/** The body, or null when it is bigger than `max` bytes. */
async function readLimited(response, max) {
  if (!response.body) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > max) return null; // leaving the loop cancels the download
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

const BROWSER_NOTE = 'Read with a browser: this page is built by JavaScript.';

/** Read a page built by JavaScript again, the way a browser shows it. */
async function readWithBrowser(href, name, ctx) {
  try {
    const { html } = await ctx.browser.render(href, { signal: ctx.deps?.signal });
    return htmlToDocuments(name, html, 'html', ctx).map((doc) => ({
      ...doc,
      builtByScript: false, // read as well as it can be
      note: doc.note ? `${BROWSER_NOTE} ${doc.note}` : BROWSER_NOTE,
    }));
  } catch (error) {
    return [failedDocument(name, 'html', 'error', `This page is built by JavaScript, and reading it with the browser failed: ${error.message}`)];
  }
}

/**
 * Fetch a link and read it into documents. Never throws: problems become a
 * document with status 'error'.
 * @param {string} raw the link as typed
 * @param {object} ctx extraction context; ctx.deps.fetch replaces fetch in tests, and
 *   ctx.browser reads pages built by JavaScript once it's set up
 */
export async function readUrl(raw, ctx) {
  const { urlTimeoutMs, maxUrlBytes, maxRedirects } = config.limits;
  const fetchImpl = ctx.deps?.fetch ?? fetch;
  const failed = (message) => [{ ...failedDocument(String(raw), 'url', 'error', message), url: String(raw) }];
  const tooBig = () => failed(`It’s larger than ${maxUrlBytes / 1024 / 1024} MB, so it wasn’t downloaded.`);
  const signal = AbortSignal.timeout(urlTimeoutMs);

  let current = String(raw).trim();
  try {
    for (let redirects = 0; ; redirects += 1) {
      const checked = checkUrl(current);
      if (checked.error) return failed(checked.error);
      const response = await fetchImpl(checked.url.href, {
        redirect: 'manual',
        signal,
        headers: { 'user-agent': USER_AGENT, accept: ACCEPT },
      });

      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        if (redirects >= maxRedirects) return failed('The link redirects too many times.');
        current = new URL(location, checked.url).href;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        const status = [response.status, response.statusText].filter(Boolean).join(' ');
        return failed(`The site answered “${status}”.`);
      }
      if (Number(response.headers.get('content-length')) > maxUrlBytes) {
        await response.body?.cancel();
        return tooBig();
      }
      const buffer = await readLimited(response, maxUrlBytes);
      if (!buffer) return tooBig();

      const file = { name: nameFor(checked.url, response), mimetype: response.headers.get('content-type'), buffer };
      let documents = await readFile(file, ctx);
      if (documents.some((doc) => doc.builtByScript) && ctx.browser?.status().state === 'ready') {
        documents = await readWithBrowser(checked.url.href, file.name, ctx);
      }
      return documents.map((doc) => ({ ...doc, url: checked.url.href }));
    }
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      return failed(`No answer within ${urlTimeoutMs / 1000} seconds.`);
    }
    const reason = error?.cause?.code ?? error?.cause?.message ?? error?.message ?? 'unknown error';
    return failed(`Couldn’t download it (${reason}).`);
  }
}
