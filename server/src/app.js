// The HTTP API:
//   GET  /api/meta           fields, presets, supported sources, whether AI mode and the browser engine are available
//   POST /api/extract        multipart form: files[] + a JSON "payload" field
//   GET  /api/browser        the browser engine's status (polled while it's being set up)
//   POST /api/browser/setup  set up the browser engine (the app's "Set up" button)
// In production it also serves the built Vue app from client/dist.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { browser as defaultBrowser } from './browser/index.js';
import { aiAvailable, config } from './config.js';
import { runExtraction } from './extract/index.js';
import { BUILTIN_FIELDS, DEFAULT_PRESET, FIELD_GROUPS, PRESETS, serializeField } from './fields/index.js';
import { BadRequestError } from './lib/errors.js';
import { listSources } from './sources/index.js';
import { parsePayload } from './validate.js';

const MB = 1024 * 1024;
const CLIENT_BUILD = fileURLToPath(new URL('../../client/dist', import.meta.url));

/** What the app needs to know about the browser engine. */
function publicBrowserStatus(browser) {
  const { state, engine, downloadMB, browserDownload, step, message } = browser.status();
  return { state, engine, downloadMB, browserDownload, step, message };
}

/** Requests from this computer only: the server, or Vite's proxy in front of it. */
export const isLoopback = (address = '') => address === '::1' || /^(?:::ffff:)?127\./.test(address);

export function getMeta(browser = defaultBrowser) {
  return {
    fields: BUILTIN_FIELDS.map(serializeField),
    groups: FIELD_GROUPS,
    presets: PRESETS,
    defaultPreset: DEFAULT_PRESET,
    sources: listSources(),
    ai: { available: aiAvailable(), model: config.ai.model },
    browser: publicBrowserStatus(browser),
    limits: {
      maxFiles: config.limits.maxFiles,
      maxFileMB: config.limits.maxFileBytes / MB,
      maxUrls: config.limits.maxUrls,
      maxLinkedPages: config.follow.maxPages,
      maxPasteChars: config.limits.maxPasteChars,
      maxCustomFields: config.limits.maxCustomFields,
      maxPatternLength: config.limits.maxPatternLength,
    },
  };
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError) {
    const messages = {
      LIMIT_FILE_SIZE: `A file is larger than ${config.limits.maxFileBytes / MB} MB.`,
      LIMIT_FILE_COUNT: `Too many files: at most ${config.limits.maxFiles} at a time.`,
      LIMIT_FIELD_VALUE: 'The pasted text is too long.',
      LIMIT_UNEXPECTED_FILE: 'Files must be sent in the "files" field.',
    };
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: messages[error.code] ?? error.message });
  }
  if (error.status && error.status < 500) return res.status(error.status).json({ error: error.message });
  console.error(error);
  return res.status(500).json({ error: 'Something went wrong on the server.' });
}

/**
 * @param {object} [deps] injectable helpers for tests: { today, fetch, aiClient, browser }
 * @param {object} [options]
 * @param {boolean} [options.serveClient=true] serve the built Vue app too. `npm run dev`
 *   turns it off: Vite serves the app then, and an old build here would only confuse.
 * @param {string} [options.clientDir] where the built app is (client/dist)
 */
export function createApp(deps = {}, { serveClient = true, clientDir = CLIENT_BUILD } = {}) {
  const app = express();
  app.disable('x-powered-by');
  const browser = deps.browser ?? defaultBrowser;

  const upload = multer({
    storage: multer.memoryStorage(), // files stay in memory and are never written to disk
    defParamCharset: 'utf8', // keep non-English file names intact
    limits: {
      files: config.limits.maxFiles,
      fileSize: config.limits.maxFileBytes,
      fieldSize: 8 * MB, // the JSON payload, which can carry a lot of pasted text
    },
  });

  app.get('/api/meta', (req, res) => {
    res.json(getMeta(browser));
  });

  app.get('/api/browser', (req, res) => {
    res.json(publicBrowserStatus(browser));
  });

  // It downloads to this computer, so it's guarded twice. Only JSON is accepted: a
  // web page elsewhere can't send JSON here without the browser asking first, and
  // this server never says yes. And only requests from this computer count.
  app.post('/api/browser/setup', (req, res) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Send this request as JSON.' });
    if (!isLoopback(req.socket.remoteAddress)) {
      return res.status(403).json({ error: 'The browser engine can only be set up from the computer DatFilter runs on.' });
    }
    browser.startSetup();
    return res.status(202).json(publicBrowserStatus(browser));
  });

  // Express 5 passes errors thrown in async handlers on to errorHandler.
  app.post('/api/extract', upload.array('files'), async (req, res) => {
    const payload = parsePayload(req.body?.payload);
    const files = (req.files ?? []).map((f) => ({ name: f.originalname, mimetype: f.mimetype, buffer: f.buffer }));
    if (!files.length && !payload.text.trim() && !payload.urls.length) {
      throw new BadRequestError('Add at least one file, some text or a link.');
    }
    // When the browser goes away before the answer is sent (Cancel), stop the work,
    // so AI requests that nobody will see aren't paid for.
    const cancelled = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) cancelled.abort();
    });
    const result = await runExtraction({ files, ...payload }, { ...deps, signal: cancelled.signal });
    if (!cancelled.signal.aborted) res.json(result);
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  // After `npm run build`, serve the Vue app too, so `npm start` runs everything.
  // Otherwise the address says where the app is, rather than "Cannot GET /".
  app.locals.servesClient = serveClient && existsSync(clientDir);
  if (app.locals.servesClient) {
    app.use(express.static(clientDir));
    app.get('/{*splat}', (req, res) => res.sendFile('index.html', { root: clientDir }));
  } else {
    app.get('/', (req, res) => {
      res.type('text').send(
        serveClient
          ? 'DatFilter’s server is running, but the app isn’t built yet. Run “npm run build”, then start the server again.'
          : 'This is DatFilter’s server. While “npm run dev” runs, the app is at http://localhost:5173 (the address Vite shows).',
      );
    });
  }

  app.use(errorHandler);
  return app;
}
