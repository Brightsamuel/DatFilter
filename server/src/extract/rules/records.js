// Turning loose "hits" (one value found somewhere in a document) into records
// (one per person). Shared by the text and table extractors.
//
// A hit looks like:
//   { field, value, confidence: 'high'|'medium'|'low', method, snippet, line, block }

export const RANK = { high: 3, medium: 2, low: 1 };

// Fields that may legitimately appear more than once for the same person.
const NEVER_SPLIT = new Set(['phone', 'nextOfKinPhone', 'address']);
// A second, different name or email is strong evidence of a second person.
const IDENTITY = new Set(['fullName', 'email']);

export function sameValue(a, b) {
  if (typeof a === 'string' && typeof b === 'string') {
    return a.toLowerCase().replace(/\s+/g, ' ') === b.toLowerCase().replace(/\s+/g, ' ');
  }
  return a === b;
}

/** Does `hit` say something different from `existing` strongly enough to mean another person? */
export function conflicts(existing, hit) {
  if (!existing || sameValue(existing.value, hit.value) || NEVER_SPLIT.has(hit.field)) return false;
  const a = RANK[existing.confidence];
  const b = RANK[hit.confidence];
  if (IDENTITY.has(hit.field)) return a >= RANK.medium && b >= RANK.medium && b >= a;
  return a === RANK.high && b === RANK.high;
}

function addToGroup(group, hit) {
  group.hits.push(hit);
  const best = group.best.get(hit.field);
  if (!best || RANK[hit.confidence] > RANK[best.confidence]) group.best.set(hit.field, hit);
}

function groupsConflict(a, b) {
  for (const [field, hit] of b.best) {
    if (conflicts(a.best.get(field), hit)) return true;
  }
  return false;
}

/**
 * Group hits (sorted in document order) into people.
 *  - 'single' mode: the whole document is one person.
 *  - 'auto' mode: inside a block of lines, a repeated name/email/labelled field
 *    with a different value starts a new person; neighbouring blocks are joined
 *    unless they disagree.
 * @returns {object[][]} one array of hits per record
 */
export function groupHits(hits, recordMode) {
  if (!hits.length) return [];
  if (recordMode === 'single') return [hits];

  const groups = [];
  let current = null;
  for (const hit of hits) {
    if (!current || current.block !== hit.block || conflicts(current.best.get(hit.field), hit)) {
      current = { block: hit.block, hits: [], best: new Map() };
      groups.push(current);
    }
    addToGroup(current, hit);
  }

  const records = [];
  for (const group of groups) {
    const last = records.at(-1);
    if (last && last.lastBlock !== group.block && !groupsConflict(last, group)) {
      for (const hit of group.hits) addToGroup(last, hit);
      last.lastBlock = group.block;
    } else {
      records.push({ ...group, lastBlock: group.block });
    }
  }
  return records.map((r) => r.hits);
}

/** Fill in missing fields that can be worked out from others (age from date of birth...). */
export function applyDerivations(best, ctx) {
  for (const field of ctx.all) {
    if (!field.derive || best.has(field.key)) continue;
    const inputs = field.derive.from.map((key) => best.get(key));
    if (inputs.some((hit) => !hit)) continue;
    const args = Object.fromEntries(field.derive.from.map((key, i) => [key, inputs[i].value]));
    const value = field.derive.compute(args, ctx);
    if (value === null || value === undefined) continue;
    const weakest = inputs.reduce((w, hit) => (RANK[hit.confidence] < RANK[w.confidence] ? hit : w));
    best.set(field.key, {
      field: field.key,
      value,
      confidence: field.derive.confidence ?? weakest.confidence,
      method: 'derived',
      snippet: weakest.snippet,
      line: weakest.line,
    });
  }
}

/**
 * Build the final records: best value per field, derived fields, and only the
 * fields the user selected. Records with nothing better than low-confidence
 * guesses are dropped.
 * @param {(hits: object[]) => string} locate describes where the record came from, given the hits behind its values
 */
export function finalizeRecords(hitGroups, ctx, doc, locate) {
  const records = [];
  for (const hits of hitGroups) {
    const best = new Map();
    for (const hit of hits) {
      const current = best.get(hit.field);
      if (!current || RANK[hit.confidence] > RANK[current.confidence]) best.set(hit.field, hit);
    }
    applyDerivations(best, ctx);

    const values = {};
    const used = []; // the hits behind the values shown, for the location
    for (const key of ctx.selectedKeys) {
      const hit = best.get(key);
      if (!hit) continue;
      values[key] = { value: hit.value, confidence: hit.confidence, method: hit.method, snippet: hit.snippet };
      used.push(hit);
    }
    if (!used.length || used.every((hit) => hit.confidence === 'low')) continue;
    records.push({ documentId: doc.id, sourceName: doc.name, location: locate(used), values });
  }
  return records;
}
