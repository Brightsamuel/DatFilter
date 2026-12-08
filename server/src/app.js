// The HTTP API:
//   GET  /api/meta     fields, presets, supported sources, whether AI mode is available
//   POST /api/extract  multipart form: files[] + a JSON "payload" field
// In production it also serves the built Vue app from client/dist.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { aiAvailable, config } from './config.js';
import { runExtraction } from './extract/index.js';
import { BUILTIN_FIELDS, DEFAULT_PRESET, FIELD_GROUPS, PRESETS, serializeField } from './fields/index.js';
import { BadRequestError } from './lib/errors.js';
import { listSources } from './sources/index.js';
import { parsePayload } from './validate.js';

const MB = 1024 * 1024;

export function getMeta() {
  return {
    fields: BUILTIN_FIELDS.map(serializeField),
    groups: FIELD_GROUPS,
    presets: PRESETS,
    defaultPreset: DEFAULT_PRESET,
    sources: listSources(),
    ai: { available: aiAvailable(), model: config.ai.model },
    limits: {
      maxFiles: config.limits.maxFiles,
      maxFileMB: config.limits.maxFileBytes / MB,
      maxUrls: config.limits.maxUrls,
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
 * @param {object} [deps] injectable helpers for tests: { today, fetch, aiClient }
 */
export function createApp(deps = {}) {
  const app = express();
  app.disable('x-powered-by');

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
    res.json(getMeta());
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
  const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*splat}', (req, res) => res.sendFile('index.html', { root: dist }));
  }

  app.use(errorHandler);
  return app;
}
