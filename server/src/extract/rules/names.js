// Finding names in text that has no "Name:" label.

import nlp from 'compromise';
import { NAME_STOPWORDS } from '../../fields/vocabulary.js';
import { normalizeName } from '../../lib/normalize.js';
import { collapseSpaces } from '../../lib/text.js';
import { RANK } from './records.js';

const CAP_WORD = "\\p{Lu}[\\p{L}'’-]+";
const nameRun = (min, max) => `(${CAP_WORD}(?:\\s+${CAP_WORD}){${min},${max}})`;

// "My name is Amina Bello"
const MY_NAME_IS = new RegExp(`\\b[Mm]y\\s+(?:[Ff]ull\\s+)?[Nn]ames?\\s+(?:is|are)\\s+${nameRun(0, 3)}`, 'gu');
// "Mr. John Smith", "Engr Chinedu Okafor"
const TITLE_NAME = new RegExp(
  `\\b(?:Mr|Mrs|Ms|Miss|Dr|Prof|Engr|Chief|Alhaji|Alhaja|Pastor|Rev|Barr|Hon)\\.?\\s+${nameRun(1, 3)}`,
  'gu',
);
// "I am Tunde Bakare" (weaker: "I am Software Engineer" also fits, hence low confidence)
const I_AM = new RegExp(`\\bI(?:\\s+am|['’]m)\\s+${nameRun(1, 3)}`, 'gu');

function hasStopword(name) {
  return name
    .toLowerCase()
    .split(/\s+/)
    .some((word) => NAME_STOPWORDS.has(word.replace(/[.'’]/g, '')));
}

/**
 * Names in a piece of unlabelled text.
 * @returns {{ value: string, confidence: string, method: string }[]}
 */
export function findNamesInText(text, { useNlp = true } = {}) {
  const found = new Map();
  const add = (raw, confidence, method, minWords = 2) => {
    const value = normalizeName(raw);
    if (!value || value.split(' ').length < minWords || hasStopword(value)) return;
    const key = value.toLowerCase();
    const previous = found.get(key);
    if (!previous || RANK[confidence] > RANK[previous.confidence]) found.set(key, { value, confidence, method });
  };

  for (const m of text.matchAll(MY_NAME_IS)) add(m[1], 'medium', 'pattern', 1);
  for (const m of text.matchAll(TITLE_NAME)) add(m[1], 'medium', 'pattern');
  for (const m of text.matchAll(I_AM)) add(m[1], 'low', 'pattern');
  // compromise knows mostly English names; labels and the rules above cover the rest.
  if (useNlp) for (const person of nlp(text).people().out('array')) add(person, 'medium', 'nlp');

  return [...found.values()];
}

const NAME_WORD = /^(?:\p{Lu}[\p{L}'’-]*\.?|\p{Lu}\.)$/u;

/**
 * Could this whole line be a name? 2–4 capitalised words, no digits or
 * symbols, and none of the stopwords ("Curriculum Vitae", "Lagos State").
 */
export function looksLikeNameLine(line) {
  const s = collapseSpaces(line.replace(/^[\s•*·\-–—]+/, ''));
  if (s.length < 4 || s.length > 50 || /[\d@:|/\\,;()]/.test(s)) return false;
  const words = s.split(' ');
  if (words.length < 2 || words.length > 4) return false;
  return words.every((w) => NAME_WORD.test(w)) && !hasStopword(s);
}
