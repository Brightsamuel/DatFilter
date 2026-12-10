// Links: download the page or file, then read it like an uploaded file.
//
// Safety: only http(s); links to this computer or a private network are
// refused, including names that point there (checked again after every
// redirect); downloads stop after a time limit, a size limit, or Cancel.

import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { config } from '../config.js';
import { decodeText } from '../lib/decode.js';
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

/** The body, or null when it is bigger than `max` bytes (with `truncate`, its first `max` bytes). */
async function readLimited(response, max, truncate = false) {
  if (!response.body) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    const room = max - size;
    size += chunk.byteLength;
    if (size > max) {
      if (!truncate) return null; // leaving the loop cancels the download
      chunks.push(Buffer.from(chunk).subarray(0, room));
      break;
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** A download that didn't work, in words. `status` is the site's answer, when it gave one. */
export class DownloadProblem extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'DownloadProblem';
    this.status = status;
  }
}

/**
 * Download a link. Every address is checked before it's requested: the link,
 * then each redirect.
 * @param {string} raw the address
 * @param {object} ctx extraction context: ctx.deps.fetch and ctx.deps.lookup stand in for the
 *   network and DNS in tests; ctx.deps.signal is the run's Cancel
 * @param {object} [options]
 * @param {number} [options.maxBytes] larger downloads stop with a problem…
 * @param {boolean} [options.truncate] …or, with this, keep their first maxBytes
 * @param {string} [options.accept] the Accept header
 * @param {(url: URL) => Promise<string>} [options.checkRedirect] a reason not to follow a redirect, or ''
 * @returns {Promise<{ url: URL, response: Response, buffer: Buffer }>} `url` is where it ended up
 * @throws {DownloadProblem}
 */
export async function download(raw, ctx, { maxBytes = config.limits.maxUrlBytes, truncate = false, accept = ACCEPT, checkRedirect } = {}) {
  const { urlTimeoutMs, maxRedirects } = config.limits;
  const fetchImpl = ctx.deps?.fetch ?? fetch;
  const cancel = ctx.deps?.signal;
  const timeout = AbortSignal.timeout(urlTimeoutMs);
  const signal = cancel ? AbortSignal.any([timeout, cancel]) : timeout;
  const tooBig = () => new DownloadProblem(`It’s larger than ${maxBytes / 1024 / 1024} MB, so it wasn’t downloaded.`);

  let current = String(raw).trim();
  try {
    for (let redirects = 0; ; redirects += 1) {
      const checked = await checkAddress(current, ctx.deps?.lookup);
      if (checked.error) throw new DownloadProblem(checked.error);
      const refused = redirects > 0 && checkRedirect ? await checkRedirect(checked.url) : '';
      if (refused) throw new DownloadProblem(refused);
      const response = await fetchImpl(checked.url.href, {
        redirect: 'manual',
        signal,
        headers: { 'user-agent': USER_AGENT, accept },
      });

      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        if (redirects >= maxRedirects) throw new DownloadProblem('The link redirects too many times.');
        current = new URL(location, checked.url).href;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        const status = [response.status, response.statusText].filter(Boolean).join(' ');
        throw new DownloadProblem(`The site answered “${status}”.`, response.status);
      }
      if (!truncate && Number(response.headers.get('content-length')) > maxBytes) {
        await response.body?.cancel();
        throw tooBig();
      }
      const buffer = await readLimited(response, maxBytes, truncate);
      if (!buffer) throw tooBig();
      return { url: checked.url, response, buffer };
    }
  } catch (error) {
    if (error instanceof DownloadProblem) throw error;
    if (cancel?.aborted) throw new DownloadProblem('Cancelled.');
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new DownloadProblem(`No answer within ${urlTimeoutMs / 1000} seconds.`);
    }
    const reason = error?.cause?.code ?? error?.cause?.message ?? error?.message ?? 'unknown error';
    throw new DownloadProblem(`Couldn’t download it (${reason}).`);
  }
}

const BROWSER_NOTE = 'Read with a browser: this page is built by JavaScript.';

/** Read a page built by JavaScript again, the way a browser shows it. Also returns that HTML. */
async function readWithBrowser(href, name, ctx) {
  try {
    const { html, finalUrl } = await ctx.browser.render(href, { signal: ctx.deps?.signal });
    const documents = htmlToDocuments(name, html, 'html', ctx).map((doc) => ({
      ...doc,
      builtByScript: false, // read as well as it can be
      note: doc.note ? `${BROWSER_NOTE} ${doc.note}` : BROWSER_NOTE,
    }));
    return { documents, html, finalUrl };
  } catch (error) {
    const message = `This page is built by JavaScript, and reading it with the browser failed: ${error.message}`;
    return { documents: [failedDocument(name, 'html', 'error', message)], html: null };
  }
}

/**
 * Fetch a link and read it into documents. Never throws: problems become a
 * document with status 'error'.
 * @param {string} raw the link
 * @param {object} ctx extraction context (see download); ctx.browser reads pages built by
 *   JavaScript once it's set up
 * @param {{ checkRedirect?: (url: URL) => Promise<string> }} [options] passed on to download
 * @returns {Promise<{ documents: object[], page: { url: URL, html: string } | null }>} `page` is
 *   the web page as read (so its links can be followed), or null when it wasn't one
 */
export async function readPage(raw, ctx, options = {}) {
  let fetched;
  try {
    fetched = await download(raw, ctx, options);
  } catch (error) {
    if (!(error instanceof DownloadProblem)) throw error;
    return { documents: [{ ...failedDocument(String(raw), 'url', 'error', error.message), url: String(raw) }], page: null };
  }

  const { url, response, buffer } = fetched;
  const file = { name: nameFor(url, response), mimetype: response.headers.get('content-type'), buffer };
  let documents = await readFile(file, ctx);
  let page = null;
  if (documents.some((doc) => doc.builtByScript) && ctx.browser?.status().state === 'ready') {
    const shown = await readWithBrowser(url.href, file.name, ctx);
    documents = shown.documents;
    if (shown.html !== null) page = { url: new URL(shown.finalUrl || url.href), html: shown.html };
  } else if (documents.some((doc) => doc.sourceType === 'html' && !doc.builtByScript)) {
    const { ok, text } = decodeText(buffer);
    if (ok) page = { url, html: text };
  }
  return { documents: documents.map((doc) => ({ ...doc, url: url.href })), page };
}
