// Checks the JSON "payload" part of an /api/extract request.

import { aiAvailable, config } from './config.js';
import { BadRequestError } from './lib/errors.js';

const MODES = ['rules', 'ai'];
const RECORD_MODES = ['auto', 'single'];
const DATE_ORDERS = ['DMY', 'MDY'];

function oneOf(value, allowed, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (!allowed.includes(value)) throw new BadRequestError(`"${value}" must be one of: ${allowed.join(', ')}.`);
  return value;
}

function stringArray(value, name, max) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new BadRequestError(`"${name}" must be a list of strings.`);
  }
  const list = value.map((v) => v.trim()).filter(Boolean);
  if (list.length > max) throw new BadRequestError(`At most ${max} ${name} at a time.`);
  return list;
}

function flag(value, name) {
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') throw new BadRequestError(`"${name}" must be true or false.`);
  return value;
}

/**
 * @param {unknown} raw the multipart "payload" field (a JSON string)
 * @returns {{ text: string, urls: string[], fields: string[], customFields: object[], options: object }}
 */
export function parsePayload(raw) {
  let payload;
  try {
    payload = typeof raw === 'string' ? JSON.parse(raw) : (raw ?? {});
  } catch {
    throw new BadRequestError('The request payload is not valid JSON.');
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new BadRequestError('The request payload must be a JSON object.');
  }

  const text = payload.text === undefined || payload.text === null ? '' : String(payload.text);
  if (text.length > config.limits.maxPasteChars) {
    throw new BadRequestError(`Pasted text is limited to ${config.limits.maxPasteChars.toLocaleString('en')} characters.`);
  }

  const urls = stringArray(payload.urls, 'links', config.limits.maxUrls);
  const fields = stringArray(payload.fields, 'fields', 200);

  const customFields = payload.customFields ?? [];
  if (!Array.isArray(customFields)) throw new BadRequestError('"customFields" must be a list.');
  if (customFields.length > config.limits.maxCustomFields) {
    throw new BadRequestError(`At most ${config.limits.maxCustomFields} custom fields.`);
  }

  const options = payload.options ?? {};
  const parsedOptions = {
    mode: oneOf(options.mode, MODES, 'rules'),
    recordMode: oneOf(options.recordMode, RECORD_MODES, 'auto'),
    dateOrder: oneOf(options.dateOrder, DATE_ORDERS, 'DMY'),
    followLinks: flag(options.followLinks, 'followLinks'),
  };
  if (parsedOptions.mode === 'ai' && !aiAvailable()) {
    throw new BadRequestError('AI mode is not set up. Add ANTHROPIC_API_KEY to server/.env and restart the server.');
  }

  return { text, urls, fields, customFields, options: parsedOptions };
}
