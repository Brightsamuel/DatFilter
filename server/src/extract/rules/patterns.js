/**
 * Values recognised by their shape (each field's `patterns`) in a piece of
 * unlabelled text: emails, phone numbers, "32 years old", custom patterns...
 * @param {string} text
 * @param {object} ctx needs ctx.patternFields
 * @param {object[]} [fields] limit the search to these fields
 * @returns {Generator<{ field: string, value: unknown }>}
 */
export function* findPatternHits(text, ctx, fields = ctx.patternFields) {
  for (const field of fields) {
    for (const spec of field.patterns) {
      const source = spec.prepare ? spec.prepare(text) : text;
      for (const m of source.matchAll(spec.re)) {
        const raw = m[spec.group] ?? m[0];
        if (!raw) continue;
        const value = field.normalize(raw, ctx);
        if (value === null || (spec.accept && !spec.accept(value))) continue;
        yield { field: field.key, value };
      }
    }
  }
}
