// Custom fields are defined by the user in the app, e.g.
//   { key: 'custom_lga', label: 'LGA', keywords: ['local government area'], pattern: '' }
// and turned into the same shape as a built-in field.

import { config } from '../config.js';
import { BadRequestError } from '../lib/errors.js';
import { normalizeText } from '../lib/normalize.js';
import { collapseSpaces, unique } from '../lib/text.js';

const KEY_PATTERN = /^custom_[a-z0-9_]{1,48}$/;

/** Compile the user's pattern. Tries Unicode mode first, then plain mode. */
function compilePattern(source, label, warnings) {
  if (source.length > config.limits.maxPatternLength) {
    warnings.push(`The pattern for "${label}" is longer than ${config.limits.maxPatternLength} characters and was ignored.`);
    return null;
  }
  for (const flags of ['giu', 'gi']) {
    try {
      return new RegExp(source, flags);
    } catch {
      // try the next set of flags
    }
  }
  warnings.push(`The pattern for "${label}" is not a valid regular expression and was ignored.`);
  return null;
}

/**
 * @param {{ key: string, label: string, keywords?: string[], pattern?: string, description?: string }} spec
 * @param {string[]} warnings collects problems that shouldn't stop the extraction
 */
export function buildCustomField(spec, warnings) {
  if (!spec || typeof spec !== 'object') throw new BadRequestError('A custom field is not an object.');
  const key = String(spec.key ?? '');
  if (!KEY_PATTERN.test(key)) throw new BadRequestError(`Custom field key "${key}" is invalid.`);
  const label = collapseSpaces(String(spec.label ?? '')).slice(0, 60);
  if (!label) throw new BadRequestError(`Custom field "${key}" needs a label.`);

  const keywords = (Array.isArray(spec.keywords) ? spec.keywords : [])
    .map((k) => collapseSpaces(String(k)).slice(0, 60))
    .filter(Boolean)
    .slice(0, 20);
  const patternSource = typeof spec.pattern === 'string' ? spec.pattern.trim() : '';
  const re = patternSource ? compilePattern(patternSource, label, warnings) : null;
  const description = collapseSpaces(String(spec.description ?? '')).slice(0, 300);

  return {
    key,
    label,
    group: 'Custom',
    type: 'text',
    custom: true,
    description: description || `Custom field: ${label}.`,
    aliases: unique([label, ...keywords]),
    // With a capture group the first group is the value, otherwise the whole match.
    patterns: re ? [{ re, group: 1 }] : [],
    normalize: (raw) => normalizeText(raw, { maxLength: 200 }),
  };
}
