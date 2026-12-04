import { BadRequestError } from '../lib/errors.js';
import { BUILTIN_FIELDS, DEFAULT_PRESET, FIELD_GROUPS, PRESETS } from './builtins.js';
import { buildCustomField } from './custom.js';

export { BUILTIN_FIELDS, DEFAULT_PRESET, FIELD_GROUPS, PRESETS };

/** The part of a field definition the browser needs (no functions or regexes). */
export function serializeField(field) {
  return {
    key: field.key,
    label: field.label,
    group: field.group,
    type: field.type,
    description: field.description,
    aliases: field.aliases,
  };
}

/**
 * Combine the built-in fields with the request's custom fields and check the
 * selection. Returns everything the extractors need.
 */
export function resolveFields(selectedKeys, customSpecs, warnings) {
  const custom = customSpecs.map((spec) => buildCustomField(spec, warnings));
  const all = [...BUILTIN_FIELDS, ...custom];
  const byKey = new Map();
  for (const field of all) {
    if (byKey.has(field.key)) throw new BadRequestError(`Field "${field.key}" is defined twice.`);
    byKey.set(field.key, field);
  }
  const selected = [...new Set(selectedKeys)];
  const unknown = selected.filter((key) => !byKey.has(key));
  if (unknown.length) throw new BadRequestError(`Unknown field(s): ${unknown.join(', ')}.`);
  if (!selected.length) throw new BadRequestError('Select at least one field to extract.');
  return { all, byKey, selectedKeys: selected };
}
