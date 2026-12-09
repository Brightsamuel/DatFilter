// Every source adapter produces "documents". There are three kinds:
//   text    -> { text }                              PDF, Word, web pages, plain text
//   table   -> { table: { rows, rowNumbers, ... } }  CSV, Excel, JSON lists, tables in pages
//   visual  -> { visual: { mediaType, base64 } }     images and scanned PDFs (AI mode only)
// `status` is 'ok' unless something went wrong ('empty', 'unsupported', 'error');
// the extraction step adds 'needs-ai' for visual documents in rules mode, and
// 'needs-browser' for linked pages built by JavaScript (`builtByScript`) with no one found.

export function textDocument(name, text, sourceType, extra = {}) {
  const empty = !String(text).trim();
  return {
    name,
    sourceType,
    kind: 'text',
    text,
    status: empty ? 'empty' : 'ok',
    ...(empty ? { message: 'No text found.' } : {}),
    ...extra,
  };
}

export function tableDocument(name, table, sourceType, extra = {}) {
  const empty = !table.rows.length;
  return {
    name,
    sourceType,
    kind: 'table',
    table,
    status: empty ? 'empty' : 'ok',
    ...(empty ? { message: 'The table has no rows.' } : {}),
    ...extra,
  };
}

export function visualDocument(name, mediaType, buffer, sourceType, extra = {}) {
  return {
    name,
    sourceType,
    kind: 'visual',
    visual: { mediaType, base64: buffer.toString('base64') },
    status: 'ok',
    ...extra,
  };
}

export function failedDocument(name, sourceType, status, message) {
  return { name, sourceType, kind: 'none', status, message };
}
