import mammoth from 'mammoth';
import { failedDocument } from './documents.js';
import { htmlToDocuments } from './html.js';

// Pictures in the document are left out: only AI mode could read them, and
// inlining them would make the HTML huge.
const dropImages = mammoth.images.imgElement(async () => ({ src: '' }));

/** Word documents: converted to HTML, so tables survive, then read like a web page. */
export default {
  id: 'docx',
  label: 'Word (.docx)',
  extensions: ['.docx', '.docm', '.dotx', '.doc', '.odt'],
  mimeTypes: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-word.document.macroenabled.12',
  ],

  // A .docx file is a zip archive (it starts with "PK") holding word/document.xml.
  sniff: (buffer) => buffer.toString('latin1', 0, 4) === 'PK\x03\x04' && buffer.includes('word/document.xml'),

  async read(input, ctx) {
    if (input.ext === '.doc' || input.ext === '.odt') {
      return [
        failedDocument(
          input.name,
          input.ext.slice(1),
          'unsupported',
          'Old Word (.doc) and OpenDocument (.odt) files can’t be read. Save the file as .docx or PDF and add it again.',
        ),
      ];
    }
    const { value: html } = await mammoth.convertToHtml(
      { buffer: input.buffer },
      { convertImage: dropImages, externalFileAccess: false },
    );
    return htmlToDocuments(input.name, html, 'docx', ctx);
  },
};
