// Rules extractor for text documents (PDF, Word, web pages, pasted text...).
//
// For every line it collects "hits" in three ways, strongest first:
//   1. labelled values      "Email: ada@example.com"          -> high confidence
//   2. values by their shape an email or phone number anywhere -> medium
//   3. names in prose        "My name is Ada Obi", NLP          -> medium / low
// then groups the hits into people (records.js).

import { RELATIONSHIP_WORDS } from '../../fields/vocabulary.js';
import { isRoleEmail, normalizePhone } from '../../lib/normalize.js';
import { collapseSpaces, splitLines } from '../../lib/text.js';
import { detectSection, resolveFieldKey, resolveSegment, scanLine } from './labels.js';
import { findNamesInText, looksLikeNameLine } from './names.js';
import { findPatternHits } from './patterns.js';
import { finalizeRecords, groupHits, RANK } from './records.js';

const MAX_LINE_LENGTH = 2000;
const NLP_LINE_LIMIT = 5000;
const NAME_FIELDS = ['fullName', 'firstName', 'lastName'];
const NEXT_OF_KIN_FIELDS = new Set(['nextOfKinName', 'nextOfKinRelationship', 'nextOfKinPhone']);

/** Split into lines; very long lines (text with no line breaks) are cut at sentence or word ends. */
function prepareLines(text) {
  const out = [];
  for (const line of splitLines(String(text).replace(/\u0000/g, ''))) {
    let rest = line;
    while (rest.length > MAX_LINE_LENGTH) {
      let cut = rest.lastIndexOf('. ', MAX_LINE_LENGTH);
      if (cut < MAX_LINE_LENGTH / 2) cut = rest.lastIndexOf(' ', MAX_LINE_LENGTH);
      if (cut < MAX_LINE_LENGTH / 2) cut = MAX_LINE_LENGTH;
      out.push(rest.slice(0, cut + 1));
      rest = rest.slice(cut + 1);
    }
    out.push(rest);
  }
  return out;
}

const snippetOf = (text) => collapseSpaces(text).slice(0, 160);

/**
 * Confidence of a value found by its shape alone. An unlabelled info@ or
 * support@ address is most likely the organisation's (a page footer), so it
 * is low: kept beside a name, but never a person on its own.
 */
export function patternConfidence(field, value) {
  return field === 'email' && isRoleEmail(value) ? 'low' : 'medium';
}

function isRelationship(text) {
  const words = text.toLowerCase().split(/[\s-]+/).filter(Boolean);
  return words.length > 0 && words.length <= 4 && words.some((w) => RELATIONSHIP_WORDS.has(w));
}

/** "Mary Okafor (Mother), 0803 123 4567" -> { name, relationship, phone } */
export function splitKinValue(value) {
  let rest = ` ${value} `;
  let phone = null;
  const phoneMatch = rest.match(/\+?\(?\d[\d\s().-]{5,22}\d/);
  if (phoneMatch) {
    phone = normalizePhone(phoneMatch[0]);
    rest = rest.replace(phoneMatch[0], ' ');
  }
  let relationship = null;
  rest = rest.replace(/\(([^)]*)\)/g, (_, inner) => {
    if (!relationship && isRelationship(inner)) relationship = inner.trim();
    return ' ';
  });
  let name = null;
  for (const part of rest.split(/[,;|/]|\s[-–—]\s/).map((p) => p.trim()).filter(Boolean)) {
    if (!relationship && isRelationship(part)) relationship = part;
    else if (!name) name = part;
  }
  return { name, relationship, phone };
}

/** The line holding the value of a label that stands alone ("Email" then "ada@example.com"). */
function findValueLine(lines, i, matcher) {
  for (let j = i + 1; j < lines.length && j <= i + 2; j += 1) {
    if (!lines[j].trim()) continue;
    if (scanLine(lines[j], matcher).some((s) => s.type === 'label')) return -1;
    if (detectSection(lines[j])) return -1;
    return j;
  }
  return -1;
}

function locateLines(hits) {
  const lines = hits.map((h) => h.line + 1);
  const first = Math.min(...lines);
  const last = Math.max(...lines);
  return first === last ? `line ${first}` : `lines ${first}–${last}`;
}

/**
 * @param {object} doc a text document
 * @param {object} ctx
 * @param {{ locate?: (hits: object[]) => string }} [options] how to describe where a record was found
 */
export function extractFromText(doc, ctx, { locate = locateLines } = {}) {
  const lines = prepareLines(doc.text);
  const wantNames = NAME_FIELDS.some((key) => ctx.selectedKeys.includes(key));
  const useNlp = wantNames && lines.length <= NLP_LINE_LIMIT;
  if (wantNames && !useNlp) {
    ctx.warnings.push(`${doc.name}: very long document, so names without a label were found with simple rules only.`);
  }

  const hits = [];
  const blocks = []; // { index, firstLine }
  const lineInfo = []; // per line: { context, hasLabel, heading }
  const consumed = new Set();
  let context = 'main';
  let inBlock = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) {
      inBlock = false;
      continue;
    }
    if (!inBlock) {
      inBlock = true;
      blocks.push({ index: blocks.length, firstLine: i });
    }
    if (consumed.has(i)) continue;

    const segments = scanLine(line, ctx.matcher);
    const labels = segments.filter((s) => s.type === 'label');
    if (!labels.some((s) => s.value)) {
      const section = detectSection(line, { hasLabels: labels.length > 0 });
      if (section) {
        context = section;
        lineInfo[i] = { context, heading: true };
        continue;
      }
    }
    lineInfo[i] = { context, hasLabel: labels.length > 0 };

    const block = blocks.length - 1;
    let pos = 0;
    const push = (field, value, confidence, method, snippet = snippetOf(line)) => {
      hits.push({ field, value, confidence, method, snippet, line: i, block, pos: pos++ });
    };

    // 1. Labelled values
    for (const seg of labels) {
      const field = resolveSegment(seg, context);
      if (!field) continue;
      let { value } = seg;
      let snippet = snippetOf(line);
      if (seg.labelOnly) {
        const j = findValueLine(lines, i, ctx.matcher);
        if (j === -1) continue;
        value = lines[j].trim();
        consumed.add(j);
        snippet = snippetOf(`${line} ${value}`);
      }
      if (field === 'nextOfKinName') {
        // "Next of Kin: Mary Okafor (Mother), 0803..." holds up to three values
        const kin = splitKinValue(value);
        const name = kin.name && ctx.byKey.get('nextOfKinName').normalize(kin.name, ctx);
        const relationship = kin.relationship && ctx.byKey.get('nextOfKinRelationship').normalize(kin.relationship, ctx);
        if (name) push('nextOfKinName', name, 'high', 'label', snippet);
        if (relationship) push('nextOfKinRelationship', relationship, 'high', 'label', snippet);
        if (kin.phone) push('nextOfKinPhone', kin.phone, 'high', 'label', snippet);
        continue;
      }
      const normalized = ctx.byKey.get(field).normalize(value, ctx);
      if (normalized !== null) push(field, normalized, 'high', 'label', snippet);
    }

    // 2. Values recognised by their shape, in text that has no label
    if (context !== 'other') {
      for (const seg of segments) {
        if (seg.type !== 'text') continue;
        for (const found of findPatternHits(seg.text, ctx)) {
          const field = resolveFieldKey(found.field, context);
          if (field) push(field, found.value, patternConfidence(field, found.value), 'pattern');
        }
      }
    }

    // 3. Names in unlabelled text
    if (wantNames && context === 'main') {
      for (const seg of segments) {
        if (seg.type !== 'text') continue;
        for (const name of findNamesInText(seg.text, { useNlp })) push('fullName', name.value, name.confidence, name.method);
      }
    }
  }

  // 4. A name-like first line of a block that also holds the person's details:
  //      JOHN DOE
  //      john.doe@example.com | 0803 123 4567
  if (wantNames) {
    for (const { index, firstLine } of blocks) {
      const info = lineInfo[firstLine];
      if (!info || info.heading || info.hasLabel || info.context !== 'main') continue;
      if (!looksLikeNameLine(lines[firstLine])) continue;
      const blockHits = hits.filter((h) => h.block === index);
      if (!blockHits.some((h) => h.field !== 'fullName' && !NEXT_OF_KIN_FIELDS.has(h.field))) continue;
      if (blockHits.some((h) => h.field === 'fullName' && RANK[h.confidence] >= RANK.medium)) continue;
      const value = ctx.byKey.get('fullName').normalize(lines[firstLine], ctx);
      if (value) {
        hits.push({
          field: 'fullName', value, confidence: 'low', method: 'heuristic',
          snippet: snippetOf(lines[firstLine]), line: firstLine, block: index, pos: -1,
        });
      }
    }
  }

  hits.sort((a, b) => a.line - b.line || a.pos - b.pos);
  return finalizeRecords(groupHits(hits, ctx.recordMode), ctx, doc, locate);
}
