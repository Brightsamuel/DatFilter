// What the server said about each document, in plain words, and what changed
// since a run (the "Run again" hint). Plain JavaScript, no Vue, so the tests can
// call it directly.

import { plural } from './format.js';

// ── Documents

/**
 * The badge for a document. `tone` picks its colours.
 * @param {{ status: string, recordCount: number }} doc
 * @returns {{ label: string, tone: 'ok' | 'muted' | 'warning' | 'error' | 'info' }}
 */
export function documentStatus(doc) {
  switch (doc.status) {
    case 'ok':
      return doc.recordCount > 0 ? { label: 'Read', tone: 'ok' } : { label: 'Nothing found', tone: 'muted' };
    case 'empty':
      return { label: 'Nothing found', tone: 'muted' };
    case 'unsupported':
      return { label: 'Can’t read', tone: 'warning' };
    case 'needs-ai':
      return { label: 'Needs AI', tone: 'info' };
    case 'needs-browser':
      return { label: 'Needs browser', tone: 'info' };
    case 'declined':
      return { label: 'AI declined', tone: 'warning' };
    default:
      return { label: 'Error', tone: 'error' };
  }
}

/** Something went wrong: the document wasn't read (a document read with no one in it was read fine). */
export const hasProblem = (doc) => doc.status !== 'ok' && doc.status !== 'empty';

/** Read, but no one found in it: its preview opens by itself, to show what was read. */
export const foundNoOne = (doc) => doc.status === 'ok' && doc.recordCount === 0;

/** "a table", "text", "an image or scan", or '' when it wasn't read at all. */
export function readAs(doc) {
  if (doc.status === 'needs-browser') return ''; // the page came without its text
  if (doc.kind === 'table') return 'a table';
  if (doc.kind === 'text') return 'text';
  if (doc.kind === 'visual') return 'an image or scan';
  return '';
}

/** The document's web address, only if it is safe to put in a link (http or https). */
export function webLink(doc) {
  return typeof doc.url === 'string' && /^https?:\/\//i.test(doc.url) ? doc.url : null;
}

/** "Found 12 people in 3 documents" */
export function runSummary(result) {
  return `Found ${plural(result.records.length, 'person', 'people')} in ${plural(result.documents.length, 'document')}`;
}

const needs = (n, what) => `${n.toLocaleString()} ${n === 1 ? 'needs' : 'need'} ${what}`;
const TALLIES = [
  { key: 'muted', tone: 'muted', words: (n) => `${n.toLocaleString()} with nothing found` },
  { key: 'needs-ai', tone: 'info', words: (n) => needs(n, 'AI') },
  { key: 'needs-browser', tone: 'info', words: (n) => needs(n, 'the browser') },
  { key: 'warning', tone: 'warning', words: (n) => `${n.toLocaleString()} can’t be read` },
  { key: 'error', tone: 'error', words: (n) => plural(n, 'error') },
];

/** The documents that weren't simply read, counted by badge: ["1 needs AI", "2 errors"]. */
export function documentTallies(documents) {
  const counts = new Map();
  for (const doc of documents) {
    const { tone } = documentStatus(doc);
    const key = tone === 'info' ? doc.status : tone; // "needs AI" and "needs the browser" apart
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return TALLIES.filter(({ key }) => counts.has(key)).map(({ key, tone, words }) => ({ key, tone, text: words(counts.get(key)) }));
}

// ── Pages read by following links

/**
 * The documents in order, with the pages read by following a link grouped under
 * that link: [{ doc, linked }], where `linked` is the list of those pages'
 * documents, or null. A group goes under the last document read from its link.
 * @param {{ url: string | null, linkedFrom: string | null }[]} documents
 */
export function groupLinkedPages(documents) {
  const groups = new Map();
  for (const doc of documents) {
    if (doc.linkedFrom) groups.set(doc.linkedFrom, [...(groups.get(doc.linkedFrom) ?? []), doc]);
  }
  const entries = documents.filter((doc) => !doc.linkedFrom).map((doc) => ({ doc, linked: null }));
  for (const [from, docs] of groups) {
    const owner = entries.findLast((entry) => entry.doc.url === from);
    if (owner) owner.linked = docs;
    else entries.push(...docs.map((doc) => ({ doc, linked: null }))); // its link isn't listed: show them plainly
  }
  return entries;
}

/**
 * A group of linked pages in a few words: `text` ("24 linked pages · 4 with people")
 * and `tallies` for the ones that weren't simply read ("1 error").
 */
export function linkedPagesSummary(docs) {
  const pageOf = (doc) => doc.url ?? doc.name; // a page can give several documents (its text, its tables)
  const pages = new Set(docs.map(pageOf)).size;
  const withPeople = new Set(docs.filter((doc) => doc.recordCount > 0).map(pageOf)).size;
  return {
    text: `${plural(pages, 'linked page')} · ${withPeople.toLocaleString()} with people`,
    tallies: documentTallies(docs).filter((tally) => tally.key !== 'muted'),
  };
}

// ── The browser engine

/**
 * What setting up the browser engine downloads, in words: `text` for a sentence,
 * `short` for a button. Both are '' when there's nothing left to download.
 * @param {{ downloadMB: number, browserDownload: boolean }} browser from the server
 */
export function setupSize({ downloadMB, browserDownload }) {
  const engine = downloadMB > 0 ? `about ${downloadMB} MB` : '';
  if (!browserDownload) return { text: engine, short: engine && `${downloadMB} MB` };
  return {
    text: engine ? `${engine}, plus a browser of over 100 MB` : 'a browser of over 100 MB',
    short: `over ${100 + Math.max(downloadMB, 0)} MB`,
  };
}

// ── What changed since a run

const OPTION_NAMES = {
  mode: 'the method',
  recordMode: 'people per document',
  dateOrder: 'the date order',
  followLinks: 'following links',
};
const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

/** ["A", "B", "C", "D", "E"] -> "A, B, C and 2 more" (never more than 3 names). */
export function listNames(names) {
  if (names.length <= 3) return LIST.format(names);
  return LIST.format([...names.slice(0, 2), `${names.length - 2} more`]);
}

const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const was = (n) => (n === 1 ? 'was' : 'were');

/**
 * Why the results may be out of date: one sentence per kind of change, or [] when
 * they match what's chosen now. Unticking a field isn't a change: its column just hides.
 * @param {{ fields: string[], customFields: object[], options: object, links?: number }} used what the
 *   run used; `links` is how many links it read (following them only matters when there were some)
 * @param {{ fields: { key: string, label: string }[], customFields: object[], options: object }} now
 *   the selected fields (in column order), every custom field, and the options
 * @returns {string[]}
 */
export function changesSinceRun(used, now) {
  const sentences = [];

  const added = now.fields.filter((field) => !used.fields.includes(field.key));
  if (added.length) {
    const their = added.length === 1 ? 'its column is' : 'their columns are';
    sentences.push(`${listNames(added.map((f) => f.label))} ${was(added.length)} selected after this run, so ${their} empty.`);
  }

  // A custom field that was in the run, is still selected, and has been edited since.
  const before = new Map(used.customFields.map((spec) => [spec.key, JSON.stringify(spec)]));
  const selected = new Set(now.fields.map((f) => f.key));
  const edited = now.customFields.filter(
    (spec) => selected.has(spec.key) && before.has(spec.key) && before.get(spec.key) !== JSON.stringify(spec),
  );
  if (edited.length) {
    sentences.push(`${listNames(edited.map((spec) => spec.label))} ${was(edited.length)} edited after this run.`);
  }

  const options = Object.keys(OPTION_NAMES).filter((key) =>
    key === 'followLinks'
      ? used.links > 0 && Boolean(used.options.followLinks) !== Boolean(now.options.followLinks)
      : used.options[key] !== now.options[key],
  );
  if (options.length) {
    sentences.push(`${capitalise(LIST.format(options.map((key) => OPTION_NAMES[key])))} ${was(options.length)} changed after this run.`);
  }

  return sentences;
}
