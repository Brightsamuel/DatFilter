// Finds "Label: value" pairs in a line of text and works out which field each
// label belongs to. Handles several labels on one line, labels whose value is
// on the next line, and labels that are about someone else ("Father's Name").

import { escapeRegExp, isAllCaps, labelKey, wordsKey } from '../../lib/text.js';
import {
  HEADING_FILLERS, HEADING_KEYWORDS, IGNORED_LABELS, JOINERS, NEXT_OF_KIN_REMAP, QUALIFIERS,
  SECTION_HEADINGS, SELF_WORDS,
} from '../../fields/vocabulary.js';

/**
 * Turn an alias into a forgiving regex: "e-mail" also matches "email" and "E mail",
 * "d.o.b" matches "DOB" and "D. O. B", "applicant's name" matches "Applicants Name".
 */
function aliasToPattern(alias) {
  let pattern = '';
  for (const ch of alias.trim().toLowerCase()) {
    if (/\s/.test(ch)) pattern += '[\\s_]+';
    else if (ch === "'" || ch === '’') pattern += "['’]?";
    else if (ch === '.') pattern += '\\.?\\s*';
    else if (ch === '-') pattern += '[-\\s]?';
    else if (ch === '/') pattern += '\\s*/\\s*';
    else pattern += escapeRegExp(ch);
  }
  return pattern;
}

/**
 * Build one regex that finds any known label, longest alias first so that
 * "Email Address" wins over "Email" and "Next of Kin Phone" over "Phone".
 *
 * @param {object[]} fields all active field definitions (built-in + custom)
 * @param {string[]} warnings
 */
export function buildLabelMatcher(fields, warnings = []) {
  const entries = new Map(); // labelKey -> { field, onlyIn }
  const patterns = new Map(); // regex source -> length of its key, for sorting
  const aliasWords = new Map(); // "email address" -> labelKey, for matching column headers

  const add = (alias, entry) => {
    const key = labelKey(alias);
    if (!key) return;
    const existing = entries.get(key);
    if (existing && existing.field !== null && existing.field !== entry.field) {
      if (entry.customLabel) {
        warnings.push(`"${alias}" is already used by a built-in field, so the custom field "${entry.customLabel}" won't match it.`);
      }
      return;
    }
    if (!existing || existing.field === null) entries.set(key, { field: entry.field, onlyIn: entry.onlyIn });
    patterns.set(aliasToPattern(alias), key.length);
    aliasWords.set(wordsKey(alias), key);
  };

  // Order matters: ignored labels first, so a field (built-in or custom) can claim them.
  for (const alias of IGNORED_LABELS) add(alias, { field: null });
  for (const field of fields) {
    for (const alias of field.aliases) add(alias, { field: field.key, customLabel: field.custom ? field.label : null });
    for (const [context, aliases] of Object.entries(field.contextAliases ?? {})) {
      for (const alias of aliases) add(alias, { field: field.key, onlyIn: context });
    }
  }

  const alternation = [...patterns.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([source]) => source)
    .join('|');

  const re = new RegExp(
    // the label, not glued to other letters...
    `(?<![\\p{L}\\p{N}])(?<label>${alternation})(?![\\p{L}\\p{N}])` +
      // ...an optional "." and "(s)" / "(dd/mm/yyyy)"...
      '\\.?(?:\\s*\\([^()\\n]{0,40}\\))?' +
      // ...then a separator: ":" "=" " - " "....." tab, or the end of the line
      '(?<sep>\\s*[:：=]|\\s+[-–—](?=\\s)|\\s*\\.{2,}|\\t|\\s*$)',
    'giu',
  );

  return {
    re,
    lookup: (text) => entries.get(labelKey(text)) ?? null,
    entries,
    // longest first, so "next of kin phone" is tried before "phone"
    aliasWords: [...aliasWords.entries()]
      .map(([words, key]) => ({ words, key }))
      .sort((a, b) => b.words.length - a.words.length),
  };
}

const KIN_PHRASE = /(?:^| )(?:next of kins?|nok|emergency)(?= |$)/g;

function toMatch(entry) {
  if (!entry.field) return { ignored: true };
  return entry.onlyIn ? { field: entry.field, onlyIn: entry.onlyIn } : { field: entry.field };
}

/** "emails" -> "email", "addresses" -> "address", "nationalities" -> "nationality" */
function singular(word) {
  if (word.length <= 3) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('sses')) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** Match lower-case words ("applicants email address") against the aliases. */
function matchWords(words, matcher) {
  const exact = matcher.lookup(words);
  if (exact) return toMatch(exact);
  const padded = ` ${words} `;
  for (const { words: alias, key } of matcher.aliasWords) {
    const at = padded.indexOf(` ${alias} `);
    if (at === -1) continue;
    // Any qualifier around the alias makes it about someone else: "Father's Name", "Name of Guardian".
    const otherWords = `${padded.slice(0, at)} ${padded.slice(at + alias.length + 2)}`.trim().split(/\s+/);
    const qualified = otherWords.some((w) => QUALIFIERS.has(w) || QUALIFIERS.has(w.replace(/s$/, '')));
    return qualified ? { ignored: true } : toMatch(matcher.entries.get(key));
  }
  return null;
}

/**
 * Which field does a column header mean?
 *  1. an exact label: "E-mail", "DOB", "phoneNumber"
 *  2. the longest alias it contains as whole words: "Applicant's Email Address" -> email
 *  3. the same with plurals made singular: "Emails" -> email
 * Next-of-kin words point the rest of the header at the next of kin: "Emergency Contact
 * Phone" -> next of kin phone, while "Next of Kin Address" is not a field we collect.
 * Headers about someone else ("Father's Name") or known non-fields ("NIN") come back
 * as { ignored: true }. `onlyIn` marks a header that only means the field in that
 * context ("Relationship" means the next of kin's only beside next-of-kin columns).
 * @returns {{ field: string, onlyIn?: string } | { ignored: true } | null}
 */
export function matchHeader(header, matcher) {
  const exact = matcher.lookup(header);
  if (exact) return toMatch(exact);
  const words = wordsKey(header);
  if (!words) return null;

  const rest = words.replace(KIN_PHRASE, ' ').replace(/\s+/g, ' ').trim();
  if (rest !== words) {
    if (rest.split(' ').every((w) => !w || JOINERS.has(w))) return { field: 'nextOfKinName' };
    const inner = matchWords(rest, matcher);
    const field = inner?.field && NEXT_OF_KIN_REMAP[inner.field];
    return field ? { field } : { ignored: true };
  }

  const match = matchWords(words, matcher);
  if (match) return match;
  const singularWords = words.split(' ').map(singular).join(' ');
  return singularWords === words ? null : matchWords(singularWords, matcher);
}

/** A label is "foreign" when the word before it makes it about someone else. */
function checkQualifier(before) {
  const words = [...before.matchAll(/[\p{L}\p{N}'’&]+/gu)];
  const last = words.at(-1);
  if (!last || before.slice(last.index + last[0].length).trim() !== '') return null;

  const raw = last[0].toLowerCase();
  const base = raw.replace(/['’]s?$/, '');
  const possessive = /['’]s?$/.test(raw);
  if (!QUALIFIERS.has(base) && !(possessive && !SELF_WORDS.has(base))) return null;

  // Extend backwards over the rest of the phrase: "Next of Kin" in "Next of Kin Address".
  let start = last.index;
  for (let k = words.length - 2; k >= 0; k -= 1) {
    const w = words[k];
    if (before.slice(w.index + w[0].length, words[k + 1].index).trim() !== '') break;
    const wb = w[0].toLowerCase().replace(/['’]s?$/, '');
    if (!QUALIFIERS.has(wb) && !JOINERS.has(wb)) break;
    start = w.index;
  }
  return { start };
}

/**
 * Split one line into labelled values and unlabelled text.
 *
 * Returns segments in line order:
 *   { type: 'label', entry, foreign, label, value, labelOnly }
 *   { type: 'text', text }
 * `labelOnly` means the line is just a label, so the value is probably on the next line.
 */
export function scanLine(line, matcher) {
  const candidates = [];
  const { re } = matcher;
  re.lastIndex = 0;
  for (let m = re.exec(line); m !== null; m = re.exec(line)) {
    const entry = matcher.lookup(m.groups.label);
    const explicit = /[:：=\-–—.\t]/.test(m.groups.sep);
    const atLineStart = /^[\s•*·▪►\-–—\d.)(]*$/.test(line.slice(0, m.index));
    // A label without a separator only counts when it stands alone on its line ("Email").
    if (entry && (explicit || atLineStart)) {
      candidates.push({
        start: m.index,
        phraseStart: m.index,
        labelEnd: m.index + m.groups.label.length,
        end: m.index + m[0].length,
        entry,
        explicit,
        atLineStart,
        foreign: false,
      });
    }
  }

  let previousEnd = 0;
  for (const c of candidates) {
    const qualifier = checkQualifier(line.slice(previousEnd, c.start));
    if (qualifier) {
      c.foreign = true;
      c.phraseStart = previousEnd + qualifier.start;
    }
    previousEnd = c.end;
  }

  const segments = [];
  const pushText = (from, to) => {
    const text = line.slice(from, to);
    if (text.trim() && !/^[\s•*·▪►\-–—|]+$/.test(text)) segments.push({ type: 'text', text });
  };

  pushText(0, candidates.length ? candidates[0].phraseStart : line.length);
  candidates.forEach((c, i) => {
    const valueEnd = i + 1 < candidates.length ? candidates[i + 1].phraseStart : line.length;
    const raw = line.slice(c.end, valueEnd);
    const lead = raw.length - raw.trimStart().length;
    const body = raw.slice(lead);
    // A value stops at a tab, 3+ spaces or a " | " divider: what follows is another column.
    const cut = body.search(/\t|\s{3,}|\s\|\s/);
    const value = (cut === -1 ? body : body.slice(0, cut)).trim();
    segments.push({
      type: 'label',
      entry: c.entry,
      foreign: c.foreign,
      label: line.slice(c.start, c.labelEnd),
      value,
      labelOnly: !value && c.atLineStart && candidates.length === 1,
    });
    if (cut !== -1) pushText(c.end + lead + cut, valueEnd);
  });
  return segments;
}

/**
 * Which field does a value belong to in the current section?
 * Next-of-kin sections redirect Name/Phone to the next-of-kin fields;
 * "other people" sections (referees, guarantors...) are skipped.
 */
export function resolveFieldKey(field, context, onlyIn) {
  if (!field) return null;
  if (onlyIn && onlyIn !== context) return null;
  if (context === 'other') return null;
  if (context === 'nextOfKin') return NEXT_OF_KIN_REMAP[field] ?? null;
  return field;
}

export function resolveSegment(segment, context) {
  if (segment.type !== 'label' || segment.foreign) return null;
  return resolveFieldKey(segment.entry.field, context, segment.entry.onlyIn);
}

// ---------------------------------------------------------------------------
// Section headings

function normalizeHeading(text) {
  let h = text
    .toLowerCase()
    .trim()
    .replace(/^[\s•*·▪►#\-–—=]+/, '')
    .replace(/^(?:(?:section|part)\s+)?(?:\d+|[ivx]+|[a-h])[.):\-–—]\s*/, '')
    .replace(/^(?:section|part)\s+(?:\d+|[ivx]+|[a-h])\b\s*/, '')
    .replace(/[\s:\-–—=*#.]+$/, '')
    .replace(/['’]s\b/g, '')
    .replace(/['’]/g, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s*\(?\d+\)?$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const words = h.split(' ');
  while (words.length > 1 && HEADING_FILLERS.has(words.at(-1))) words.pop();
  h = words.join(' ');
  return h;
}

const HEADING_SETS = Object.fromEntries(
  Object.entries(SECTION_HEADINGS).map(([context, list]) => [context, new Set(list.map(normalizeHeading))]),
);

/**
 * If the line is a section heading, return the section it starts:
 * 'nextOfKin', 'other' or 'main'. Otherwise null.
 * Generic headings ("WORK HISTORY") are only recognised on lines without labels.
 */
export function detectSection(line, { hasLabels = false } = {}) {
  const raw = line.trim();
  if (!raw || raw.length > 60 || /@|\d{3,}/.test(raw)) return null;
  const heading = normalizeHeading(raw);
  for (const context of ['nextOfKin', 'other', 'main']) {
    if (HEADING_SETS[context].has(heading)) return context;
  }
  if (hasLabels) return null;
  const words = heading.split(' ');
  if (isAllCaps(raw) && words.length <= 6 && words.some((w) => HEADING_KEYWORDS.has(w))) return 'main';
  return null;
}
