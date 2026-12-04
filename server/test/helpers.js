import { runExtraction } from '../src/extract/index.js';
import { PRESETS } from '../src/fields/builtins.js';

export const ALL_FIELDS = PRESETS.find((p) => p.id === 'all').fields;
/** A fixed "today" so ages don't change as time passes: 3 December 2026. */
export const TODAY = new Date(2026, 11, 3);

/** Run the extractor on pasted text and return the records as { field: value } objects. */
export async function extractText(text, { fields = ALL_FIELDS, customFields = [], recordMode = 'auto', dateOrder = 'DMY' } = {}) {
  const result = await runExtraction(
    { files: [], text, urls: [], fields, customFields, options: { mode: 'rules', recordMode, dateOrder } },
    { today: TODAY },
  );
  return { ...result, people: result.records.map(simplify) };
}

/** Same, for files: [{ name, buffer, mimetype? }]. */
export async function extractFiles(files, { fields = ALL_FIELDS, customFields = [], recordMode = 'auto', dateOrder = 'DMY', deps = {} } = {}) {
  const result = await runExtraction(
    { files, text: '', urls: [], fields, customFields, options: { mode: 'rules', recordMode, dateOrder } },
    { today: TODAY, ...deps },
  );
  return { ...result, people: result.records.map(simplify) };
}

/** Same, for links; pass deps.fetch to stand in for the network. */
export async function extractUrls(urls, { fields = ALL_FIELDS, deps = {} } = {}) {
  const result = await runExtraction(
    { files: [], text: '', urls, fields, customFields: [], options: { mode: 'rules', recordMode: 'auto', dateOrder: 'DMY' } },
    { today: TODAY, ...deps },
  );
  return { ...result, people: result.records.map(simplify) };
}

export function simplify(record) {
  return Object.fromEntries(Object.entries(record.values).map(([key, v]) => [key, v.value]));
}
