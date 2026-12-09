// Talking to the server. Components never call fetch themselves: they go
// through the stores, and the stores use these functions.

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const OFFLINE = 'Can’t reach the server. Is it running? Start everything with “npm run dev”.';

async function readJson(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    // not JSON (a proxy error page, say)
  }
  if (!response.ok) {
    if (response.status >= 502 && response.status <= 504 && !body?.error) throw new ApiError(OFFLINE, response.status);
    throw new ApiError(body?.error ?? `The server answered ${response.status}.`, response.status);
  }
  return body;
}

/** fetch, with "can't reach the server" in plain words. */
async function send(url, init) {
  let response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (error.name === 'AbortError') throw error; // cancelled: not an error to show
    throw new ApiError(OFFLINE, 0);
  }
  return readJson(response);
}

/** What the server can do: fields, presets, sources, AI and browser engine availability, limits. */
export function getMeta() {
  return send('/api/meta');
}

/** How the browser engine is: { state: missing|installing|ready|failed, engine, downloadMB, browserDownload, step, message }. */
export function getBrowserStatus() {
  return send('/api/browser');
}

/** Start setting up the browser engine (the server downloads it). Answers with its status. */
export function setUpBrowser() {
  // Sent as JSON: the server accepts nothing else here (see server/src/app.js).
  return send('/api/browser/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
}

/**
 * Run an extraction.
 * @param {{ files: File[], text: string, urls: string[], fields: string[], customFields: object[], options: object }} request
 * @param {{ signal?: AbortSignal }} [init] abort the signal to cancel
 * @returns {Promise<{ documents: object[], records: object[], warnings: string[], stats: object }>}
 */
export async function extract({ files, text, urls, fields, customFields, options }, { signal } = {}) {
  const body = new FormData();
  body.set('payload', JSON.stringify({ text, urls, fields, customFields, options }));
  for (const file of files) body.append('files', file, file.name);
  return send('/api/extract', { method: 'POST', body, signal });
}
