// Normalizers turn a raw piece of text into a clean value, or null when the
// text isn't a valid value for the field. Both extractors (rules and AI) run
// every value through these, so results look the same whichever one found them.

import { collapseSpaces, isAllCaps, isAllLower, titleCase } from './text.js';
import { DATE_IN_TEXT_PATTERN, isPlausibleBirthDate, parseDate } from './dates.js';

const PLACEHOLDERS = new Set([
  'n/a', 'na', 'n.a', 'nil', 'none', 'null', 'undefined', 'nan', 'unknown',
  'not applicable', 'not available', 'tbd', 'xxx', '-', '--', '---', '?', '.', '..', '...',
]);

/**
 * Tidy a raw value: collapse spaces, strip separators and bullets at the edges,
 * and treat blanks such as "N/A" or "______" (an unfilled form line) as empty.
 */
export function cleanValue(raw) {
  if (raw === null || raw === undefined) return '';
  let s = collapseSpaces(String(raw));
  s = s.replace(/^[\s:;,|•*·\-–—=>_]+/, '').replace(/[\s:;,|•*·\-–—=_]+$/, '');
  if (!s || PLACEHOLDERS.has(s.toLowerCase())) return '';
  return s;
}

/** Plain text with a length limit. Optionally turns ALL CAPS into Title Case. */
/**
 * @param {object} [options]
 * @param {number} [options.maxLength]
 * @param {boolean} [options.fixCaps] ALL CAPS / all lower -> Title Case
 * @param {boolean} [options.words] the value is words ("Nigerian", "Mother"), never an
 *   email or a number such as a phone that landed in the wrong column
 */
export function normalizeText(raw, { maxLength = 120, fixCaps = false, words = false } = {}) {
  const s = cleanValue(raw);
  if (!s || s.length > maxLength) return null;
  if (words && /@|\d{3,}/.test(s)) return null;
  return fixCaps && (isAllCaps(s) || isAllLower(s)) ? titleCase(s) : s;
}

// ---------------------------------------------------------------------------
// Names

const TITLE_PREFIX = new RegExp(
  '^(?:(?:mr|mrs|ms|miss|mx|master|dr|doctor|prof|professor|engr|eng|arc|barr|barrister|chief|' +
    'alhaji|alhaja|hajia|hajiya|mallam|malam|pastor|rev|reverend|fr|sir|dame|lady|madam|madame|' +
    'hon|honourable|capt|captain|col|gen|lt|sgt|prince|princess|oba|otunba|elder|deacon|deaconess|' +
    'bishop|evang|evangelist|apostle|imam|sheikh)\\.?\\s+)+',
  'i',
);
const NAME_SUFFIX = /,?\s+(?:jr|sr|ii|iii|iv|phd|ph\.d|mba|msc|bsc|ba|ma|md|esq|fca|aca|acca|mnse|fnse)\.?$/i;
const NOT_IN_NAMES = /[\d@#$%^&*=+<>{}[\]\\/|_~:;!?"]/;

/**
 * "MR. CHINEDU OKAFOR" -> "Chinedu Okafor"; "Okafor, Chinedu John" -> "Chinedu John Okafor".
 * Rejects anything with digits or symbols, and anything longer than 6 words.
 */
export function normalizeName(raw) {
  let s = cleanValue(raw);
  if (!s) return null;
  s = collapseSpaces(s.replace(/\([^)]*\)/g, ' ')).replace(TITLE_PREFIX, '');

  // "Surname, Other Names" is reordered; "John Doe, Lagos" keeps only the part before the comma.
  const comma = s.indexOf(',');
  if (comma !== -1) {
    const left = s.slice(0, comma).trim();
    const right = s.slice(comma + 1).trim();
    const rightIsName = /^[\p{L}'’.\-\s]+$/u.test(right) && right.split(/\s+/).length <= 3;
    s = !left.includes(' ') && right && rightIsName ? `${right} ${left}` : left;
  }
  while (NAME_SUFFIX.test(s)) s = s.replace(NAME_SUFFIX, '');
  s = collapseSpaces(s.replace(/[.\s]+$/, ''));

  if (s.length < 2 || s.length > 80 || NOT_IN_NAMES.test(s)) return null;
  if (s.split(' ').length > 6 || !/\p{L}{2}/u.test(s)) return null;
  if (isAllCaps(s) || isAllLower(s)) return titleCase(s);
  // Forms often write the surname in capitals: "Chinedu OKAFOR". Short words like "JK" may be initials.
  return s
    .split(' ')
    .map((word) => (word.length >= 3 && isAllCaps(word) ? titleCase(word) : word))
    .join(' ');
}

// ---------------------------------------------------------------------------
// Email

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}/;

/** "john [at] example [dot] com" -> "john@example.com" */
export function deobfuscateEmails(s) {
  return s
    .replace(/\s*[[(]\s*at\s*[\])]\s*/gi, '@')
    .replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, '.');
}

// Mailboxes that belong to an organisation or a role, not to a person.
const ROLE_MAILBOXES = new Set([
  'info', 'information', 'contact', 'contacts', 'contactus', 'hello', 'hi', 'admin', 'administrator',
  'support', 'help', 'helpdesk', 'sales', 'enquiries', 'enquiry', 'inquiries', 'inquiry', 'office',
  'mail', 'team', 'careers', 'jobs', 'hr', 'recruitment', 'noreply', 'donotreply', 'webmaster',
  'postmaster', 'billing', 'accounts', 'finance', 'marketing', 'press', 'media', 'news', 'newsletter',
  'service', 'customerservice', 'customercare', 'care', 'feedback', 'privacy', 'legal', 'security',
  'abuse', 'reception', 'frontdesk', 'bookings', 'booking', 'orders', 'general',
]);

/** info@, support@, no-reply@...: an organisation's address rather than a person's. */
export function isRoleEmail(email) {
  return ROLE_MAILBOXES.has(String(email).split('@')[0].toLowerCase().replace(/[._-]/g, ''));
}

export function normalizeEmail(raw) {
  const s = deobfuscateEmails(cleanValue(raw)).replace(/^mailto:/i, '');
  const m = s.match(EMAIL);
  if (!m) return null;
  const email = m[0].toLowerCase().replace(/^[.'-]+|[.'-]+$/g, '');
  const [local, domain] = email.split('@');
  if (!local || local.length > 64 || email.includes('..') || !domain?.includes('.')) return null;
  return email;
}

// ---------------------------------------------------------------------------
// Phone

/**
 * Keeps digits and a leading "+": "+234 (0) 803-123-4567" -> "+2348031234567".
 * Returns null for dates and for anything with fewer than 7 or more than 15 digits.
 */
export function normalizePhone(raw) {
  const s = cleanValue(raw).replace(/\(0\)/g, '');
  const m = s.match(/\+?\(?\d[\d\s().-]{5,22}\d/);
  if (!m) return null;
  const run = m[0].trim();
  if (/^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}$/.test(run)) return null; // that's a date
  const digits = run.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return (run.startsWith('+') ? '+' : '') + digits;
}

/**
 * A number found without a "Phone:" label is only trusted when it looks like a
 * phone number: it starts with + (10+ digits) or 0 (10–14 digits).
 */
export function isLikelyPhone(normalized) {
  const digits = normalized.replace(/\D/g, '');
  if (normalized.startsWith('+')) return digits.length >= 10;
  return normalized.startsWith('0') && digits.length >= 10 && digits.length <= 14;
}

// ---------------------------------------------------------------------------
// Age and date of birth

const UNITS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** "thirty-two" -> 32, "one hundred and two" -> 102. Returns null for anything else. */
export function wordsToNumber(s) {
  const words = String(s).toLowerCase().replace(/-/g, ' ').split(/\s+/).filter((w) => w && w !== 'and');
  if (!words.length || words.length > 3) return null;
  let total = 0;
  for (const w of words) {
    if (w in UNITS) total += UNITS[w];
    else if (w in TENS) total += TENS[w];
    else if (w === 'hundred') total = (total || 1) * 100;
    else return null;
  }
  return total;
}

/** "32", "32 years", "32yrs", "Thirty-two" -> 32. Must be 0–120. */
export function normalizeAge(raw) {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= 0 && raw <= 120 ? raw : null;
  const s = cleanValue(raw).toLowerCase();
  if (!s || s.length > 30) return null;
  const numbers = s.match(/\d+(?:\.\d+)?/g);
  let n;
  if (numbers) {
    if (numbers.length !== 1) return null;
    n = Math.floor(Number(numbers[0]));
  } else {
    n = wordsToNumber(s.replace(/\b(?:years?|yrs?|old|of age|about|around|approx(?:imately)?)\b\.?/g, ' ').trim());
  }
  if (n === null || Number.isNaN(n) || n < 0 || n > 120) return null;
  return n;
}

const DATE_IN_TEXT = new RegExp(DATE_IN_TEXT_PATTERN, 'i');

/** Any supported date format -> "YYYY-MM-DD", only if it's a plausible birth date. */
export function normalizeDateOfBirth(raw, ctx = {}) {
  const options = { dateOrder: ctx.dateOrder, today: ctx.today ?? new Date() };
  let parsed = raw instanceof Date ? parseDate(raw, options) : parseDate(cleanValue(raw), options);
  if (!parsed && typeof raw === 'string') {
    // "12/03/1990 (34 years)" -> look for a date inside the text
    const m = raw.match(DATE_IN_TEXT);
    if (m) parsed = parseDate(m[0], options);
  }
  return parsed && isPlausibleBirthDate(parsed, options.today) ? parsed.iso : null;
}

// ---------------------------------------------------------------------------
// Values from a small set (gender, marital status, religion)

/**
 * Build a normalizer that maps known words to one canonical value
 * ("m", "MALE" -> "Male") and keeps anything else as typed.
 * Unfilled form options such as "Male / Female" are ambiguous and return null.
 */
export function normalizeChoice(map, maxLength = 40) {
  return (raw) => {
    const s = normalizeText(raw, { maxLength, words: true });
    if (!s) return null;
    const key = s.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (map[key]) return map[key];
    const matches = new Set(key.split(' ').map((word) => map[word]).filter(Boolean));
    if (matches.size === 1) return [...matches][0];
    if (matches.size > 1) return null;
    return isAllCaps(s) || isAllLower(s) ? titleCase(s) : s;
  };
}
