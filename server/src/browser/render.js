// Reading a page the way a browser shows it: its scripts run first, then its
// HTML is taken. One browser is shared by all pages and closes again after a
// minute without work. Each page gets a fresh private window (a temporary
// profile, so none of your own browser's cookies or logins), and every request
// it makes is checked like a link: nothing on this computer or a private network.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { checkAddress, USER_AGENT } from '../sources/url.js';
import { CHROMIUM_DIR, findBrowser, PLAYWRIGHT_DIR } from './engine.js';

// Not needed to read the page's text, and the largest downloads.
const SKIPPED_RESOURCES = new Set(['image', 'media', 'font']);

let playwright = null;
let browserPromise = null;
let idleTimer = null;
let active = 0;
const waiting = [];

async function loadPlaywright() {
  if (!playwright) {
    // Where setup put a downloaded browser, if it had to download one.
    process.env.PLAYWRIGHT_BROWSERS_PATH = CHROMIUM_DIR;
    playwright = await import(pathToFileURL(join(PLAYWRIGHT_DIR, 'index.mjs')).href);
  }
  return playwright;
}

function getBrowser() {
  if (!browserPromise) {
    browserPromise = (async () => {
      const { chromium } = await loadPlaywright();
      const found = findBrowser();
      const browser = await chromium.launch({ headless: true, ...(found ? { executablePath: found.path } : {}) });
      browser.on('disconnected', () => {
        browserPromise = null;
      });
      return browser;
    })();
    browserPromise.catch(() => {
      browserPromise = null;
    });
  }
  return browserPromise;
}

function closeBrowser() {
  const closing = browserPromise;
  browserPromise = null;
  closing?.then((browser) => browser.close()).catch(() => {});
}

// At most config.browser.concurrency pages at once; the others wait their turn.
function acquire() {
  clearTimeout(idleTimer);
  if (active < config.browser.concurrency) {
    active += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}

function release() {
  const next = waiting.shift();
  if (next) return next(); // the place passes straight on
  active -= 1;
  if (active === 0) {
    idleTimer = setTimeout(closeBrowser, config.browser.idleCloseMs);
    idleTimer.unref(); // doesn't keep the server from stopping
  }
}

/** Playwright's errors as one plain sentence. */
function plainError(error) {
  const first = String(error?.message ?? error).split('\n')[0].replace(/^[\w.]+: /, '');
  if (error?.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(first)) {
    return new Error(`No answer within ${config.browser.pageTimeoutMs / 1000} seconds.`);
  }
  return new Error(first.replace(/ at https?:\/\/\S+$/, ''));
}

/** Allows a request only to the public internet (each site's name is looked up once per page). */
function guard() {
  const checks = new Map(); // host -> Promise<boolean>
  const allowed = (url) => {
    const { host } = new URL(url);
    if (!checks.has(host)) checks.set(host, checkAddress(url).then((checked) => !checked.error));
    return checks.get(host);
  };
  return {
    async request(route) {
      const request = route.request();
      try {
        if (SKIPPED_RESOURCES.has(request.resourceType()) || !(await allowed(request.url()))) {
          await route.abort('blockedbyclient');
        } else {
          await route.continue();
        }
      } catch {
        // the page closed meanwhile
      }
    },
    async socket(ws) {
      const url = ws.url().replace(/^ws/i, 'http'); // checked like the web address it would reach
      if (await allowed(url).catch(() => false)) ws.connectToServer();
      else ws.close().catch(() => {});
    },
  };
}

/**
 * Open a page in the browser, let its scripts run, and return its HTML.
 * @param {string} url an address already checked by checkUrl
 * @param {{ signal?: AbortSignal }} [options] aborting closes the page
 * @returns {Promise<{ html: string, finalUrl: string }>}
 */
export async function renderPage(url, { signal } = {}) {
  signal?.throwIfAborted();
  await acquire();
  let context = null;
  const onAbort = () => context?.close().catch(() => {});
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const browser = await getBrowser();
    context = await browser.newContext({ userAgent: USER_AGENT, acceptDownloads: false, serviceWorkers: 'block' });
    signal?.throwIfAborted();
    const checks = guard();
    await context.route('**/*', checks.request);
    await context.routeWebSocket(/.*/, checks.socket);
    const page = await context.newPage();
    context.on('page', (popup) => popup !== page && popup.close().catch(() => {})); // no popups

    // Not "load": that waits for everything the page asks for, other sites' analytics
    // scripts included, which can take many seconds. Once the page's own scripts have
    // run ("DOMContentLoaded"), wait until its requests settle, for at most settleMs:
    // that's when an app has fetched and shown its content.
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.browser.pageTimeoutMs });
    if (response && response.status() >= 400) {
      throw new Error(`The site answered “${[response.status(), response.statusText()].filter(Boolean).join(' ')}”.`);
    }
    await page.waitForLoadState('networkidle', { timeout: config.browser.settleMs }).catch(() => {});
    const html = await page.content();
    if (Buffer.byteLength(html) > config.limits.maxUrlBytes) {
      throw new Error(`The page is larger than ${config.limits.maxUrlBytes / 1024 / 1024} MB.`);
    }
    return { html, finalUrl: page.url() };
  } catch (error) {
    signal?.throwIfAborted();
    throw plainError(error);
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await context?.close().catch(() => {});
    release();
  }
}

/** Start the browser once, to be sure setup worked. */
export async function checkBrowser() {
  await acquire();
  try {
    const browser = await getBrowser();
    await (await browser.newContext()).close();
  } catch (error) {
    throw plainError(error);
  } finally {
    release();
  }
}
