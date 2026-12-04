// Turning bytes into text when we don't know the encoding.

/** Many control characters means it's a binary file, not text. */
function looksBinary(bytes) {
  let suspicious = 0;
  for (const b of bytes) {
    if (b === 0 || b < 0x09 || (b > 0x0d && b < 0x20 && b !== 0x1b)) suspicious += 1;
  }
  return suspicious > bytes.length * 0.01;
}

/**
 * Decode a buffer as text. Handles UTF-8, UTF-16 (with or without a byte-order
 * mark) and old Windows-1252 files.
 * @returns {{ ok: boolean, text: string }} ok is false for binary data
 */
export function decodeText(buffer) {
  if (!buffer?.length) return { ok: true, text: '' };
  const b = buffer;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return { ok: true, text: new TextDecoder('utf-8').decode(b.subarray(3)) };
  if (b[0] === 0xff && b[1] === 0xfe) return { ok: true, text: new TextDecoder('utf-16le').decode(b.subarray(2)) };
  if (b[0] === 0xfe && b[1] === 0xff) return { ok: true, text: new TextDecoder('utf-16be').decode(b.subarray(2)) };

  const sample = b.subarray(0, 65536);
  let zerosEven = 0;
  let zerosOdd = 0;
  for (let i = 0; i < sample.length; i += 1) {
    if (sample[i] === 0) {
      if (i % 2) zerosOdd += 1;
      else zerosEven += 1;
    }
  }
  const half = sample.length / 2;
  if (zerosOdd > half * 0.6 && zerosEven < half * 0.1) return { ok: true, text: new TextDecoder('utf-16le').decode(b) };
  if (zerosEven > half * 0.6 && zerosOdd < half * 0.1) return { ok: true, text: new TextDecoder('utf-16be').decode(b) };

  if (looksBinary(sample)) return { ok: false, text: '' };
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(b) };
  } catch {
    return { ok: true, text: new TextDecoder('windows-1252').decode(b) };
  }
}
