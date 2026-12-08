// The people data a page gives search engines: schema.org "Person" entries,
// written either as JSON-LD (a <script type="application/ld+json"> block, which
// isn't shown on the page) or as microdata (itemscope / itemprop attributes).
// The values are exact, so they become a table whose column headings are
// DatFilter's own field labels, and the table reader takes it from there.

import { normalizeGrid } from './tables.js';

/** schema.org property -> the label of the field it fills (see fields/builtins.js). */
const COLUMNS = [
  ['name', 'Full name'],
  ['givenName', 'First name'],
  ['familyName', 'Last name'],
  ['email', 'Email'],
  ['telephone', 'Phone'],
  ['address', 'Address'],
  ['birthDate', 'Date of birth'],
  ['gender', 'Gender'],
  ['nationality', 'Nationality'],
  ['jobTitle', 'Occupation'],
];
const NAME_PROPERTIES = new Set(['name', 'givenName', 'familyName']);
const PERSON_TYPES = new Set(['person', 'patient']);
const PERSON_ITEMTYPE = /schema\.org\/(?:Person|Patient)(?:$|[\s/#?])/i;
const ADDRESS_PARTS = ['streetAddress', 'postOfficeBoxNumber', 'addressLocality', 'addressRegion', 'postalCode', 'addressCountry'];

const MAX_PEOPLE = 500;
const MAX_DEPTH = 8;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** "https://schema.org/Male", "schema:Person" -> "Male", "Person" */
const withoutVocabulary = (s) => String(s).replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, '');

function isPerson(object) {
  const types = [object['@type']].flat().filter((t) => typeof t === 'string');
  return types.some((t) => PERSON_TYPES.has(withoutVocabulary(t).toLowerCase()));
}

/** The text of a value: a string, the first of a list, or the name of an object ({ "@type": "Country", "name": … }). */
function textOf(value, depth = 0) {
  if (value === null || value === undefined || depth > 3) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value).replace(/\s+/g, ' ').trim();
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = textOf(item, depth + 1);
      if (text) return text;
    }
    return '';
  }
  if (isObject(value)) return textOf(value['@value'] ?? value.name, depth + 1);
  return '';
}

/** A PostalAddress (from JSON-LD or microdata) as one line: "12 Allen Avenue, Ikeja, Lagos". */
function addressOf(value) {
  const address = Array.isArray(value) ? value.find((v) => v) : value;
  if (!isObject(address) || address.name) return textOf(address);
  return ADDRESS_PARTS.map((part) => textOf(address[part])).filter(Boolean).join(', ');
}

function cellFor(property, object) {
  const raw = object[property];
  if (property === 'address') return addressOf(raw);
  const text = textOf(raw);
  if (property === 'email') return text.replace(/^mailto:/i, '');
  if (property === 'telephone') return text.replace(/^tel:/i, '');
  if (property === 'gender') return withoutVocabulary(text);
  return text;
}

/**
 * One table row for a person, or null when there's too little to go on: a name and
 * at least one other detail (so a blog post's bare `author: { name }` isn't a person).
 */
function personRow(object) {
  const cells = COLUMNS.map(([property]) => cellFor(property, object));
  const named = COLUMNS.some(([property], i) => NAME_PROPERTIES.has(property) && cells[i]);
  const details = COLUMNS.some(([property], i) => !NAME_PROPERTIES.has(property) && cells[i]);
  return named && details ? cells : null;
}

// ── JSON-LD

/**
 * Every person in the data: in lists, in "@graph", or inside other things
 * (an Organization's employee or member, a team's members…). A person's own
 * properties aren't searched: their spouse or parents aren't people in the list.
 */
function findPeople(node, found, depth = 0) {
  if (found.length >= MAX_PEOPLE || depth > MAX_DEPTH || node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) findPeople(item, found, depth + 1);
    return;
  }
  if (isPerson(node)) {
    found.push(node);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key !== '@context') findPeople(value, found, depth + 1);
  }
}

function jsonLdPeople($) {
  const people = [];
  $('script[type]').each((_, script) => {
    if (!/^application\/ld\+json\s*(?:;|$)/i.test(script.attribs.type.trim())) return;
    try {
      findPeople(JSON.parse($(script).text()), people);
    } catch {
      // broken JSON: skip this block
    }
  });
  return people;
}

// ── Microdata

/** The value an itemprop element holds. */
function propValue($, element, depth) {
  const node = $(element);
  if (node.is('[itemscope]')) return depth < MAX_DEPTH ? scopeProperties($, element, depth + 1) : null;
  const tag = element.name.toLowerCase();
  if (node.attr('content') !== undefined) return node.attr('content');
  if (tag === 'a' || tag === 'link' || tag === 'area') return node.attr('href') ?? '';
  if (tag === 'time') return node.attr('datetime') ?? node.text();
  if (tag === 'data' || tag === 'meter') return node.attr('value') ?? node.text();
  if (['img', 'audio', 'video', 'source', 'iframe', 'embed', 'track'].includes(tag)) return null;
  return node.text();
}

/** The properties of one itemscope, leaving out those of scopes inside it. */
function scopeProperties($, scope, depth = 0) {
  const properties = {};
  $(scope)
    .find('[itemprop]')
    .filter((_, element) => $(element).parent().closest('[itemscope]')[0] === scope)
    .each((_, element) => {
      const value = propValue($, element, depth);
      if (value === null || value === '') return;
      for (const name of element.attribs.itemprop.split(/\s+/).filter(Boolean)) properties[name] ??= value;
    });
  return properties;
}

function microdataPeople($) {
  const people = [];
  $('[itemscope][itemtype]').each((_, element) => {
    if (people.length >= MAX_PEOPLE || !PERSON_ITEMTYPE.test(element.attribs.itemtype)) return;
    // A person inside another person's scope (their spouse, say) is one of their details.
    if ($(element).parent().closest('[itemscope][itemtype]').is((_, outer) => PERSON_ITEMTYPE.test(outer.attribs.itemtype))) return;
    people.push(scopeProperties($, element));
  });
  return people;
}

/**
 * The page's schema.org people as a table (headings in the first row), or null
 * when there are none.
 * @param {import('cheerio').CheerioAPI} $ the loaded page
 */
export function peopleFromStructuredData($) {
  const rows = [];
  const seen = new Set();
  for (const person of [...jsonLdPeople($), ...microdataPeople($)]) {
    const row = personRow(person);
    const id = row && JSON.stringify(row);
    if (!row || seen.has(id)) continue; // the same person given both ways
    seen.add(id);
    rows.push(row);
    if (rows.length >= MAX_PEOPLE) break;
  }
  if (!rows.length) return null;

  // Only the columns someone has a value in.
  const used = COLUMNS.map((_, i) => rows.some((row) => row[i]));
  const keep = (cells) => cells.filter((_, i) => used[i]);
  const grid = [keep(COLUMNS.map(([, label]) => label)), ...rows.map(keep)];
  return normalizeGrid(grid, { hasHeader: true, firstRowNumber: 0, unit: 'person' }).table;
}
