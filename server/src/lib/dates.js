// Date parsing for dates of birth. Accepts the formats people actually type:
//   1990-03-12 · 12/03/1990 · 12-03-90 · 12.03.1990 · 12 March 1990
//   12th of March, 1990 · March 12, 1990 · Mon 12 Mar 1990 · JS Date objects (Excel)
// Ambiguous numeric dates (03/04/1990) follow the dateOrder option: 'DMY' or 'MDY'.

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

/** Regex source for month names and their abbreviations ("sept", "Mar"). */
export const MONTH_NAME_PATTERN =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

/**
 * Regex source that finds a date inside longer text, e.g. "born on 12th March, 1990 in Enugu".
 * Use it with the 'i' flag.
 */
export const DATE_IN_TEXT_PATTERN = [
  '\\d{4}-\\d{1,2}-\\d{1,2}',
  '\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}',
  `\\d{1,2}(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+(?:${MONTH_NAME_PATTERN})\\.?,?[\\s-]+\\d{2,4}`,
  `(?:${MONTH_NAME_PATTERN})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{2,4}`,
].map((p) => `(?:${p})`).join('|');

const WEEKDAYS = /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)\b\.?,?/g;

function monthFromName(name) {
  const n = name.replace(/\.$/, '');
  if (n.length < 3) return null;
  const index = MONTHS.findIndex((m) => m.startsWith(n));
  return index === -1 ? null : index + 1;
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Two-digit years: "05" -> 2005, "95" -> 1995 (pivot on the current year). */
function expandYear(year, today) {
  if (year >= 100) return year;
  const currentTwoDigits = today.getFullYear() % 100;
  return year <= currentTwoDigits ? 2000 + year : 1900 + year;
}

function build(year, month, day) {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return null;
  if (!(month >= 1 && month <= 12)) return null;
  if (!(day >= 1 && day <= daysInMonth(year, month))) return null;
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, iso };
}

/**
 * Parse one date. Returns { year, month, day, iso } or null.
 * @param {string|Date} input
 * @param {{ dateOrder?: 'DMY'|'MDY', today?: Date }} [options]
 */
export function parseDate(input, { dateOrder = 'DMY', today = new Date() } = {}) {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return build(input.getUTCFullYear(), input.getUTCMonth() + 1, input.getUTCDate());
  }

  let s = String(input ?? '').trim().toLowerCase();
  if (!s) return null;

  // ISO first (also handles a trailing time: 1990-03-12T00:00:00Z).
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t\s].*)?$/);
  if (m) return build(+m[1], +m[2], +m[3]);

  s = s
    .replace(WEEKDAYS, ' ')
    .replace(/(\d+)(?:st|nd|rd|th)\b/g, '$1')
    .replace(/\bof\b/g, ' ')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // All-numeric: 12/03/1990, 12-03-90, 12.03.1990, 12 03 1990
  m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    const year = expandYear(+m[3], today);
    let day;
    let month;
    if (a > 12 && b <= 12) [day, month] = [a, b];
    else if (b > 12 && a <= 12) [month, day] = [a, b];
    else if (dateOrder === 'MDY') [month, day] = [a, b];
    else [day, month] = [a, b];
    return build(year, month, day);
  }

  // With a month name: "12 march 1990", "march 12 1990", "1990 march 12", "12-mar-90"
  if (/[a-z]/.test(s)) {
    s = s.replace(/[-/.]/g, ' ').replace(/\s+/g, ' ').trim();
    m = s.match(/^(\d{1,2}) ([a-z]+) (\d{2}|\d{4})$/);
    if (m) return build(expandYear(+m[3], today), monthFromName(m[2]), +m[1]);
    m = s.match(/^([a-z]+) (\d{1,2}) (\d{2}|\d{4})$/);
    if (m) return build(expandYear(+m[3], today), monthFromName(m[1]), +m[2]);
    m = s.match(/^(\d{4}) ([a-z]+) (\d{1,2})$/);
    if (m) return build(+m[1], monthFromName(m[2]), +m[3]);
  }

  return null;
}

/** A birth date must fall between 1900-01-01 and today. */
export function isPlausibleBirthDate(parsed, today = new Date()) {
  if (!parsed) return false;
  const todayIso = toIsoDate(today);
  return parsed.iso >= '1900-01-01' && parsed.iso <= todayIso;
}

/** Local calendar date of a Date object as YYYY-MM-DD. */
export function toIsoDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Whole years between a YYYY-MM-DD birth date and `today`. */
export function ageOn(birthIso, today = new Date()) {
  const [year, month, day] = birthIso.split('-').map(Number);
  let age = today.getFullYear() - year;
  const thisMonth = today.getMonth() + 1;
  if (thisMonth < month || (thisMonth === month && today.getDate() < day)) age -= 1;
  return age;
}
