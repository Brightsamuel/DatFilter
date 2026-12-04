// Small string helpers shared across the server.

/** Escape a string so it can be used literally inside a RegExp. */
export function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Collapse every run of whitespace (including non-breaking spaces) to one space and trim. */
export function collapseSpaces(s) {
  return String(s).replace(/\s+/g, ' ').trim();
}

/** True when the string has capital letters and no lowercase ones ("JOHN DOE"). */
export function isAllCaps(s) {
  return /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s);
}

/** True when the string has lowercase letters and no capitals ("john doe"). */
export function isAllLower(s) {
  return /\p{Ll}/u.test(s) && !/\p{Lu}/u.test(s);
}

/** "JOHN O'NEIL-DOE" -> "John O'Neil-Doe". Leaves "'s" lowercase ("People's"). */
export function titleCase(s) {
  return s
    .toLowerCase()
    .replace(/(^|[\s\-'’(./])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase())
    .replace(/(['’])S\b/g, '$1s');
}

/**
 * Reduce a label or column header to a comparison key: lowercase letters and
 * digits only. "D.O.B" -> "dob", "E-mail Address" -> "emailaddress",
 * "Applicant's Name" -> "applicantsname".
 */
export function labelKey(s) {
  return String(s)
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * Like labelKey but keeps word boundaries, for "does this header contain that
 * alias as whole words" checks: "Applicant's E-mail Address" -> "applicants e mail address".
 */
export function wordsKey(s) {
  return String(s)
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2') // camelCase -> camel Case
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Split text into lines, accepting \r\n, \r, form feeds and vertical tabs. */
export function splitLines(text) {
  return String(text).replace(/\r\n?|[\f\v]/g, '\n').split('\n');
}

/** Remove duplicates while keeping the original order. */
export function unique(items) {
  return [...new Set(items)];
}
