import { getDocumentProxy, inspectPages } from 'unpdf';
import { config } from '../config.js';
import { failedDocument, textDocument, visualDocument } from './documents.js';

// A page with fewer visible characters than this has (almost) no text layer.
const MIN_PAGE_CHARS = 20;
// Form fields whose value says nothing on its own.
const SKIP_FIELD_TYPES = new Set(['checkbox', 'button', 'signature']);

/** The text of one page, with the line breaks PDF.js reports (as unpdf's extractText does). */
async function pageText(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();
  return content.items
    .filter((item) => item.str != null)
    .map((item) => item.str + (item.hasEOL ? '\n' : ''))
    .join('');
}

/** "fullName" / "full_name" -> "full Name" / "full name", so field names read like labels. */
function fieldLabel(name) {
  return String(name)
    .split('.')
    .at(-1)
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .replace(/[_\-]+/g, ' ')
    .replace(/\[\d+\]$/, '')
    .trim();
}

/**
 * Values typed into a fillable PDF form live in its fields, not in the page
 * text. They come back as "Label: value" lines.
 */
async function formFieldLines(pdf) {
  let fields;
  try {
    fields = await pdf.getFieldObjects();
  } catch {
    return [];
  }
  const entries = fields instanceof Map ? [...fields] : Object.entries(fields ?? {});
  const lines = [];
  for (const [name, widgets] of entries) {
    const widget = widgets.find((w) => typeof w.value === 'string' && w.value.trim() && w.value !== 'Off');
    if (!widget || SKIP_FIELD_TYPES.has(widget.type)) continue;
    lines.push(`${fieldLabel(name)}: ${widget.value.replace(/\s+/g, ' ').trim()}`);
  }
  return lines;
}

/** Same whitespace clean-up as unpdf's mergePages, keeping line structure. */
function mergePages(pages) {
  return pages
    .join('\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

const visibleChars = (text) => text.replace(/\s/g, '').length;

/** Pages with (almost) no text that are mostly covered by images: scans. */
async function scannedPages(pdf, pages) {
  const lowText = pages.flatMap((text, i) => (visibleChars(text) < MIN_PAGE_CHARS ? [i + 1] : []));
  if (!lowText.length) return [];
  try {
    const { pages: inspected } = await inspectPages(pdf);
    return lowText.filter((n) => (inspected[n - 1]?.imageCoverage ?? 0) >= 0.5);
  } catch {
    return [];
  }
}

function pageList(numbers) {
  return numbers.length === 1 ? `Page ${numbers[0]}` : `Pages ${numbers.join(', ')}`;
}

/** PDFs: the text layer (and any filled-in form fields). Scans become images for AI mode. */
export default {
  id: 'pdf',
  label: 'PDF',
  extensions: ['.pdf'],
  mimeTypes: ['application/pdf'],

  sniff: (buffer) => buffer.subarray(0, 1024).includes('%PDF-'),

  async read(input) {
    let pdf;
    try {
      pdf = await getDocumentProxy(new Uint8Array(input.buffer), {
        isEvalSupported: false,
        maxImageSize: 4096 * 4096,
        verbosity: 0,
      });
    } catch (error) {
      if (error?.name === 'PasswordException') {
        return [failedDocument(input.name, 'pdf', 'unsupported', 'This PDF is password-protected. Remove the password and add it again.')];
      }
      throw error;
    }

    try {
      const total = pdf.numPages;
      const count = Math.min(total, config.limits.maxPdfPages);
      const pages = [];
      for (let n = 1; n <= count; n += 1) pages.push(await pageText(pdf, n));
      const formLines = await formFieldLines(pdf);

      if (visibleChars(pages.join('')) < MIN_PAGE_CHARS && !formLines.length) {
        return [
          visualDocument(input.name, 'application/pdf', input.buffer, 'pdf', {
            note: 'This PDF has no text layer, so it is probably a scan.',
          }),
        ];
      }

      const notes = [];
      if (total > count) notes.push(`Only the first ${count} of ${total} pages were read.`);
      const scanned = await scannedPages(pdf, pages);
      if (scanned.length) notes.push(`${pageList(scanned)} looked scanned (no text), so ${scanned.length === 1 ? 'it was' : 'they were'} skipped.`);
      if (formLines.length) notes.push(`Read ${formLines.length} filled-in form field${formLines.length === 1 ? '' : 's'}.`);

      let text = mergePages(pages);
      if (formLines.length) text += `\n\n${formLines.join('\n')}`;
      return [textDocument(input.name, text, 'pdf', notes.length ? { note: notes.join(' ') } : {})];
    } finally {
      await pdf.loadingTask.destroy(); // frees PDF.js's memory for this file
    }
  },
};
