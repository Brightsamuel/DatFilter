import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Load server/.env no matter which folder the server is started from.
dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const MB = 1024 * 1024;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

export const config = {
  port: Number(process.env.PORT) || 3001,
  // Listen on this computer only: the app handles personal data.
  host: process.env.HOST || '127.0.0.1',

  limits: {
    maxFiles: 20,
    maxFileBytes: 20 * MB,
    maxPasteChars: 2_000_000,
    maxUrls: 10,
    urlTimeoutMs: 15_000,
    maxUrlBytes: 10 * MB,
    maxRedirects: 5,
    maxPdfPages: 500,
    maxTableRows: 50_000,
    maxImageBytes: 5 * MB,
    maxCustomFields: 30,
    maxPatternLength: 200,
  },

  ai: {
    model: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
    // Extraction is a straightforward task, so low effort keeps it quick and cheap.
    effort: EFFORTS.includes(process.env.AI_EFFORT) ? process.env.AI_EFFORT : 'low',
    // Long texts are sent in parts of about this many characters (split at line ends).
    chunkChars: 60_000,
    // Requests to Anthropic at once, across all the documents of a run.
    concurrency: 3,
    // Room for the answer. Answers are streamed, so a long one doesn't time out;
    // one that still doesn't fit is split in two and asked again.
    maxTokens: 64_000,
  },

  // "Also read the pages they link to" in the Links tab (see sources/links.js).
  follow: {
    maxPages: 30, // per link typed in
    timeMs: 120_000, // per run: following stops after this long
    minDelayMs: 1_000, // between two requests to one site
    maxCrawlDelayMs: 10_000, // a longer Crawl-delay in a site's robots.txt is cut to this
    robotsMaxBytes: 500 * 1024, // robots.txt files are read up to this size (RFC 9309's minimum)
  },

  // Reading pages built by JavaScript (set up from the app; see browser/engine.js).
  browser: {
    // A Chrome, Edge or Chromium to use instead of the one found on this computer.
    path: process.env.BROWSER_PATH || '',
    // The version installed into browser-engine/ (no dependencies, about 13 MB).
    playwrightVersion: '1.65.2',
    pageTimeoutMs: 30_000,
    // Once the page's own scripts have run, wait up to this long for its requests to settle.
    settleMs: 5_000,
    concurrency: 2, // pages read at once
    idleCloseMs: 60_000, // the browser closes after this long without a page to read
  },
};

/** AI mode is offered only when an Anthropic API key is configured. */
export function aiAvailable() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}
