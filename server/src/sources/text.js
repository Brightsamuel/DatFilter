import { decodeText } from '../lib/decode.js';
import { failedDocument, textDocument } from './documents.js';

/** Plain text files. Anything without a better adapter is also tried as text. */
export default {
  id: 'text',
  label: 'Plain text',
  extensions: ['.txt', '.text', '.md', '.markdown', '.log', '.eml', '.vcf', '.rtf'],
  mimeTypes: ['text/plain', 'text/markdown', 'message/rfc822', 'text/vcard'],

  async read(input) {
    const { ok, text } = decodeText(input.buffer);
    if (!ok) return [failedDocument(input.name, 'text', 'unsupported', 'This file is binary, not text.')];
    return [textDocument(input.name, input.ext === '.rtf' ? stripRtf(text) : text, 'text')];
  },
};

/** Very small RTF-to-text: drops control words and groups, keeps the words. */
function stripRtf(rtf) {
  return rtf
    .replace(/\\par[d]?\b/g, '\n')
    .replace(/\\'[0-9a-f]{2}/gi, '')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '');
}
