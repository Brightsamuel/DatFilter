import { config } from '../config.js';
import { failedDocument, visualDocument } from './documents.js';

// The image formats Claude can read, recognised by their first bytes.
const FORMATS = [
  { mediaType: 'image/png', extensions: ['.png'], test: (b) => b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' },
  { mediaType: 'image/jpeg', extensions: ['.jpg', '.jpeg', '.jfif'], test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mediaType: 'image/gif', extensions: ['.gif'], test: (b) => b.toString('latin1', 0, 4) === 'GIF8' },
  {
    mediaType: 'image/webp',
    extensions: ['.webp'],
    test: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  },
];

const formatOf = (buffer) => FORMATS.find((f) => f.test(buffer));

/** Photos and scans of forms. Only AI mode can read them. */
export default {
  id: 'image',
  label: 'Images (AI mode)',
  extensions: FORMATS.flatMap((f) => f.extensions),
  mimeTypes: FORMATS.map((f) => f.mediaType),

  sniff: (buffer) => Boolean(formatOf(buffer)),

  async read(input) {
    const format = formatOf(input.buffer);
    if (!format) return [failedDocument(input.name, 'image', 'unsupported', 'This file isn’t a PNG, JPEG, GIF or WebP image.')];
    const max = config.limits.maxImageBytes;
    if (input.buffer.length > max) {
      return [
        failedDocument(
          input.name,
          'image',
          'unsupported',
          `Images over ${max / 1024 / 1024} MB can’t be read. Make the image smaller and add it again.`,
        ),
      ];
    }
    return [visualDocument(input.name, format.mediaType, input.buffer, 'image')];
  },
};
