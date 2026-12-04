import { extractFromTable } from './table.js';
import { extractFromText } from './text.js';

/** The rules extractor: free, offline, and explainable. */
export function extractWithRules(doc, ctx) {
  if (doc.kind === 'text') return extractFromText(doc, ctx);
  if (doc.kind === 'table') return extractFromTable(doc, ctx);
  return [];
}
