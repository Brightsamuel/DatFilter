import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Load server/.env no matter which folder the server is started from.
dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const MB = 1024 * 1024;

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
    effort: process.env.AI_EFFORT || 'low',
    chunkChars: 60_000,
    concurrency: 3,
    maxTokens: 32_000,
  },
};

/** AI mode is offered only when an Anthropic API key is configured. */
export function aiAvailable() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}
