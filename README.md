# DatFilter

Pull bio data (names, emails, phone numbers, ages and more) out of any document: filled-in forms, CVs, staff lists,
spreadsheets, web pages, PDFs, even photos of forms. You choose the fields you want. DatFilter gives you back one clean
table of people that you can search, sort, download, copy or print.

It's also a project for learning Vue 3, so the code is commented for someone learning, and
[Where each Vue idea is used](#where-each-vue-idea-is-used) points at the exact lines.

## What it does

- **Reads almost anything.** Drop in files of any type, paste text, or add links. It reads PDF (fillable forms
  included), Word (.docx), Excel (.xlsx), CSV/TSV, JSON, web pages and plain text, and it recognises a file by what it
  holds as well as by its name. Photos and scanned PDFs need AI mode.
- **Reads the web, within limits.** A link is read like a file, along with the people data many sites keep for search
  engines. It can also read the pages a link points to on the same site, such as each person's page on a staff list.
  Pages built by JavaScript can be read with an optional browser engine, downloaded only if you choose.
- **You choose the fields.** 17 built-in fields: full, first and last name; email, phone and address; age, date of
  birth, gender, marital status, nationality, state of origin and religion; occupation; next of kin, their relationship
  and their phone. Presets pick common sets, ★ makes a field required, and you can add your own custom fields.
- **Two ways to read.** **Rules** (the default) is free, works offline and shows where each value came from.
  **AI** (Claude) is optional and also reads messy text, photos and scans.
- **A table you can work with.**
  - Duplicates are merged (same email or phone).
  - Search and sort, and put the columns in your own order (drag a heading).
  - A dot marks a value the extractor was less sure of; hover over a value to see how it was found.
  - Download as CSV, Excel or JSON, copy, or print.
- **Private by design.**
  - Files are read in memory and never saved.
  - The server only listens on this computer.
  - Results live only in the open browser tab; only your settings are remembered (in the browser).

## Run it

You need [Node.js](https://nodejs.org/) 22.12 or newer (it was built with Node 24), which comes with npm.

```sh
npm install
npm run dev
```

Then open http://localhost:5173. `npm run dev` starts both halves at once:
- the server on port 3001, which restarts when you change its code
- the Vue app on Vite's port 5173, which updates the page as you edit

To try it, add the files in [`samples/`](samples/): made-up people (all emails are at example.com), one file of each
kind. `npm run samples` writes them again. The content stays the same, but the Word, Excel and PDF files store the
time they were made, so git will show them as changed.

| Command | What it does |
|---|---|
| `npm run dev` | Server and app with live reload. Open http://localhost:5173 |
| `npm test` | The server and client tests |
| `npm run build` | Builds the app into `client/dist` |
| `npm start` | The server alone, serving the built app: run `npm run build` first, then open http://localhost:3001 |
| `npm run samples` | Writes the sample files into `samples/` |

### Settings

Everything works without settings. To change one, copy [`server/.env.example`](server/.env.example) to `server/.env`,
edit it, and restart the server.

| Setting | What it does |
|---|---|
| `ANTHROPIC_API_KEY` | Turns on AI mode (see below) |
| `ANTHROPIC_MODEL` | The Claude model AI mode uses. Default: `claude-opus-5-5` |
| `AI_EFFORT` | How much effort the model spends: `low` (default, plenty for this), `medium`, `high`, `xhigh` or `max` |
| `BROWSER_PATH` | A Chrome, Edge or Chromium for the browser engine to use, instead of the one it finds (see [Pages built by JavaScript](#pages-built-by-javascript-optional)) |
| `HOST`, `PORT` | Where the server listens. Default: `127.0.0.1` (this computer only) and `3001`. If you change the port, change the proxy in [`client/vite.config.js`](client/vite.config.js) too |

Limits (20 files of up to 20 MB, 10 links and 30 pages followed from each, 500 PDF pages, 50,000 table rows…) are in
[`server/src/config.js`](server/src/config.js).

### AI mode (optional)

1. Get an API key from the [Anthropic Console](https://console.anthropic.com/).
2. Put it in `server/.env`: `ANTHROPIC_API_KEY=your-key`.
3. Restart `npm run dev`. The server prints `AI mode: on (claude-opus-5-5)`.
4. In **Options**, choose **AI (Claude)**.

Good to know:
- **It costs money.** Each run is charged to the key's Anthropic account. Tables (spreadsheets, CSV, JSON lists, tables
  in web pages) are still read by their columns, for free: they're already in order.
- **The contents of your documents are sent to Anthropic's API.** Only use AI mode for data you're allowed to share
  that way. The app says so when you choose it.
- **If Claude declines to read a document**, the API reads it again with Anthropic's recommended fallback model, and
  the document's note says so. If that model declines too, the document is marked **AI declined**.
- A value written word for word in the document gets high confidence; anything else gets a dot (medium). Everything
  read from a photo or scan has a dot, since there's no text to check it against.
- Long texts are sent in parts, three requests at a time. **Cancel** stops the requests to Anthropic too.

### Links

In the **Links** tab, add up to 10 web pages or files. The server downloads each one and reads it like a file you
dropped in.

- **People data for search engines.** Many sites describe their people in a form meant for search engines
  ([schema.org](https://schema.org/Person)). DatFilter reads that too, as a table named "‹page› › people data".
- **Following links.** Tick **Also read the pages they link to (same site only)** to read the pages each link points
  to as well. To be polite to the site:
  - only pages on the same site (with or without `www.`), one step away: the links on those pages aren't followed;
  - at most 30 pages per link, and 2 minutes in all per run;
  - one request at a time, at least a second apart (longer if the site asks for it in its `robots.txt`, up to 10 s);
  - pages the site's `robots.txt` asks robots not to read are skipped. If its `robots.txt` can't be read because the
    site is having problems, nothing on that site is followed.

  The pages read are listed under their link, and the link's note says how many were read and why any weren't. In AI
  mode each one is sent to Claude and charged.
- **Blocked:** links to this computer or to your local network, including site names that lead there. Every redirect
  is checked again.

### Pages built by JavaScript (optional)

Some sites send an almost empty page, and your browser builds it with JavaScript. DatFilter notices this and marks such
a link **Needs browser**. To read these pages it can use a *browser engine*, which you set up from the app: the panel
under the documents says what it would download, and nothing is downloaded until you click **Set up**.

- **What it downloads:** [`playwright-core`](https://www.npmjs.com/package/playwright-core) (about 13 MB), which drives
  the Chrome or Edge already on your computer. Only when it finds neither does it also download a browser of its own
  (over 100 MB). The button shows the size.
- **Where it goes:** the `browser-engine` folder inside DatFilter's folder (git leaves it out). **To remove it, delete
  that folder.**
- **How it reads a page:** in a private window, so none of your own cookies or logins are used. Pictures, video and
  fonts aren't loaded, and everything the page asks for is checked like a link. The browser closes after a minute
  without work.
- **Who can set it up:** only someone using this computer. Other websites and other devices on your network can't
  start the download.
- To use another browser, set `BROWSER_PATH` in `server/.env`.

## How it works

```
files · pasted text · links
  └─▶ sources: one adapter per kind of file ──▶ documents (text, table or image)
        └─▶ extractor: rules or AI, for the fields you chose ──▶ records (one per person)
              └─▶ browser: merge duplicates → ★ filter → search → sort → pages → download
```

The server reads and extracts; the browser does everything after that, so searching and sorting are instant.

```
DatFilter/
├─ server/                 Node + Express 5
│  ├─ src/app.js           the API: GET /api/meta, POST /api/extract, the browser engine's setup
│  ├─ src/config.js        limits, AI and browser engine settings
│  ├─ src/sources/         one adapter per kind of input (pdf.js, csv.js, html.js…); url.js and links.js for links
│  ├─ src/browser/         the optional browser engine: finding Chrome or Edge, setting it up, reading pages
│  ├─ src/fields/          the built-in fields and presets (builtins.js), custom fields (custom.js)
│  ├─ src/extract/         rules/ (labels, tables, patterns, names) and ai.js
│  ├─ src/lib/             dates, cleaning values, decoding text
│  ├─ scripts/             make-samples.js
│  └─ test/                server tests
├─ client/                 Vue 3 + Pinia + Vite
│  ├─ src/main.js          starts the app
│  ├─ src/App.vue          the page
│  ├─ src/api.js           the only code that talks to the server
│  ├─ src/stores/          shared state (Pinia): meta, fields, extraction, results
│  ├─ src/components/      one .vue file per part of the page
│  ├─ src/composables/     reusable reactive code: usePersistentRef, usePrinting
│  ├─ src/utils/           plain functions (merging, exports…), tested in client/test
│  └─ src/styles/main.css  hand-written CSS, light and dark
├─ browser-engine/         the browser engine, once you set it up (not in git; delete it to remove it)
├─ samples/                files to try it with
└─ PLAN.md                 the plan, and every decision made while building it
```

## Add a field

**Without code:** in the app, go to **Fields → + Add a custom field**. Its name is also a label to look for
("Matric number: 2019/1234"). You can add other labels, and a pattern (a regular expression) for values written without
a label. Custom fields are remembered in your browser.

**As a built-in field:** add an entry to `BUILTIN_FIELDS` in
[`server/src/fields/builtins.js`](server/src/fields/builtins.js#L37). For example, a genotype field, placed after
Religion:

```js
  {
    key: 'genotype',
    label: 'Genotype',
    group: 'Personal', // one of FIELD_GROUPS: where its checkbox goes
    type: 'text',
    description: 'Genotype: AA, AS, AC, SS or SC.', // shown when you hover over the checkbox
    aliases: ['genotype', 'blood genotype', 'hb genotype'], // labels and column headings that mean this field
    // Turn what was written into a clean value, or null when it isn't one (it's skipped then).
    normalize: (raw) => {
      const value = String(raw ?? '').toUpperCase().replace(/\s+/g, '');
      return ['AA', 'AS', 'AC', 'SS', 'SC'].includes(value) ? value : null;
    },
  },
```

Restart the server and reload the page. That one entry is enough:
- The checkbox appears under Personal.
- The field joins the "Full bio-data form" and "Everything" presets.
- Forms with "Genotype:" and tables with a Genotype column fill it in.
- AI mode asks for it too.

Fields can also have `patterns` (to find a value with no label) and `derive` (to work it out from other fields, the way
age comes from the date of birth): see the email and age fields in the same file.

Add a test to [`server/test/text-extract.test.js`](server/test/text-extract.test.js):

```js
it('reads the genotype', async () => {
  const { people } = await extractText('Name: Ada Obi\nGenotype: as', { fields: ['fullName', 'genotype'] });
  assert.deepEqual(people, [{ fullName: 'Ada Obi', genotype: 'AS' }]);
});
```

## Add a kind of source

A source adapter turns one kind of input into documents. Each document is text, a table or an image: the extractors
already know what to do with those. For example, contact cards exported from a phone (`.vcf`), as a new file
`server/src/sources/vcard.js`:

```js
import { decodeText } from '../lib/decode.js';
import { failedDocument, tableDocument } from './documents.js';
import { normalizeGrid } from './tables.js';

/** A property's value: "EMAIL;TYPE=work:ada@example.com" gives "ada@example.com". */
const property = (card, name) => new RegExp(`^${name}(?:;[^:\\n]*)?:(.*)$`, 'im').exec(card)?.[1].trim() ?? '';

/** Contact cards (.vcf), as phones and email programs export them: one row per card. */
export default {
  id: 'vcard',
  label: 'Contact cards (vCard)',
  extensions: ['.vcf', '.vcard'],
  mimeTypes: ['text/vcard', 'text/x-vcard'],

  // Sure when the file starts with BEGIN:VCARD. That outranks text.js, which also claims .vcf.
  sniff: (buffer) => /^\s*BEGIN:VCARD/i.test(decodeText(buffer.subarray(0, 64)).text),

  async read(input) {
    const { ok, text } = decodeText(input.buffer);
    if (!ok) return [failedDocument(input.name, 'vcard', 'unsupported', 'This file is binary, not a vCard.')];
    const cards = text.split(/^END:VCARD/im).filter((card) => /BEGIN:VCARD/i.test(card));
    const grid = [
      ['Name', 'Email', 'Phone'], // headings the Full name, Email and Phone fields know
      ...cards.map((card) => [property(card, 'FN'), property(card, 'EMAIL'), property(card, 'TEL')]),
    ];
    // Row 0 is the heading row, so the first card is "card 1".
    const { table, note } = normalizeGrid(grid, { hasHeader: true, firstRowNumber: 0, unit: 'card' });
    return [tableDocument(input.name, table, 'vcard', note ? { note } : {})];
  },
};
```

Then add it to `ADAPTERS` in [`server/src/sources/index.js`](server/src/sources/index.js#L24):

```js
import vcard from './vcard.js';

const ADAPTERS = [text, csv, excel, json, pdf, docx, html, image, vcard];
```

How an adapter is chosen: each one scores the input ([`pickAdapter`](server/src/sources/index.js#L47)).
- **3:** its `sniff()` is sure about the content.
- **2:** the file name's extension is one of its own.
- **1.5:** its `sniff()` says `'maybe'`.
- **1:** the type the browser sent.

The highest score wins. A file no adapter wants is read as plain text if it is text. If your format can be pasted as
text, add it to `PASTE_ADAPTERS` too.

The new source is listed in the app ("Best read: …") without any change to the Vue code. Add a test to
[`server/test/sources.test.js`](server/test/sources.test.js):

```js
it('reads contact cards', async () => {
  const vcf = 'BEGIN:VCARD\nVERSION:3.0\nFN:Ada Obi\nEMAIL;TYPE=work:ada.obi@example.com\nTEL;TYPE=cell:0803 123 4567\nEND:VCARD\n';
  const { people, records } = await extractFiles([{ name: 'phone.vcf', buffer: Buffer.from(vcf) }], { fields: ['fullName', 'email', 'phone'] });
  assert.deepEqual(people, [{ fullName: 'Ada Obi', email: 'ada.obi@example.com', phone: '08031234567' }]);
  assert.equal(records[0].location, 'card 1');
});
```

## Where each Vue idea is used

The links go to the exact lines. Most of them have a comment saying what the idea is for.

### Templates

| Idea | Where |
|---|---|
| A single-file component with `<script setup>` | [AppCard.vue](client/src/components/AppCard.vue) (the smallest one) |
| `{{ }}` text and `:attribute` binding | [AppCard.vue:18-22](client/src/components/AppCard.vue#L18-L22) |
| `v-if`, `v-else-if`, `v-else` | [App.vue:149-178](client/src/App.vue#L149-L178), [BrowserSetup.vue:48-65](client/src/components/BrowserSetup.vue#L48-L65) |
| `v-show` (hidden, but kept on the page) | [SourceInput.vue:93](client/src/components/SourceInput.vue#L93) |
| `v-for` with `:key` | [SourceInput.vue:118](client/src/components/SourceInput.vue#L118), [FieldSelector.vue:50-53](client/src/components/FieldSelector.vue#L50-L53) |
| `<template>` to group without adding an element | [ResultsTable.vue:182](client/src/components/ResultsTable.vue#L182) |
| `:class` from an object, and from a function | [SourceInput.vue:101](client/src/components/SourceInput.vue#L101), [ResultsTable.vue:103-110](client/src/components/ResultsTable.vue#L103-L110) |
| Events with modifiers (`.prevent`, `.enter.ctrl`), `$event` | [SourceInput.vue:102-105](client/src/components/SourceInput.vue#L102-L105), [SourceInput.vue:169](client/src/components/SourceInput.vue#L169), [SourceInput.vue:84](client/src/components/SourceInput.vue#L84) |
| …and when not to use `.prevent` | [ResultsTable.vue:65-72](client/src/components/ResultsTable.vue#L65-L72) |
| `v-model` on a text box, radio buttons, a checkbox, a select | [SourceInput.vue:139](client/src/components/SourceInput.vue#L139), [ExtractionOptions.vue:23](client/src/components/ExtractionOptions.vue#L23), [ResultsToolbar.vue:46](client/src/components/ResultsToolbar.vue#L46), [TablePager.vue:29](client/src/components/TablePager.vue#L29) |
| `v-model` straight into a store | [ResultsToolbar.vue:35](client/src/components/ResultsToolbar.vue#L35) |

### Reactivity

| Idea | Where |
|---|---|
| `ref` | [extraction.js:30-32](client/src/stores/extraction.js#L30-L32) |
| `shallowRef` for big values that are replaced, never edited | [extraction.js:26-29](client/src/stores/extraction.js#L26-L29), [extraction.js:53](client/src/stores/extraction.js#L53) |
| `reactive` for a form's draft | [CustomFieldForm.vue:16-23](client/src/components/CustomFieldForm.vue#L16-L23) |
| `computed` | [fields.js:41-71](client/src/stores/fields.js#L41-L71) |
| A chain of computeds (each step only re-runs when needed) | [results.js:43-55](client/src/stores/results.js#L43-L55) |
| `watch` with `immediate` | [extraction.js:42-48](client/src/stores/extraction.js#L42-L48) |
| `watch` on several things at once | [results.js:69-73](client/src/stores/results.js#L69-L73) |
| `watch` with `deep` | [usePersistentRef.js:22-33](client/src/composables/usePersistentRef.js#L22-L33) |
| `flush: 'post'` (after the page has updated) | [App.vue:60-72](client/src/App.vue#L60-L72), [ResultsTable.vue:31-39](client/src/components/ResultsTable.vue#L31-L39) |
| `onWatcherCleanup` | [DropdownPanel.vue:34-44](client/src/components/DropdownPanel.vue#L34-L44) |
| `nextTick` | [usePrinting.js:15-19](client/src/composables/usePrinting.js#L15-L19), [SourceInput.vue:30](client/src/components/SourceInput.vue#L30), [ColumnManager.vue:28-33](client/src/components/ColumnManager.vue#L28-L33) |

### Components working together

| Idea | Where |
|---|---|
| Props | [AppCard.vue:9-12](client/src/components/AppCard.vue#L9-L12), [CustomFieldForm.vue:6-12](client/src/components/CustomFieldForm.vue#L6-L12) |
| Destructured props (Vue 3.5) | [ValueCell.vue:7-13](client/src/components/ValueCell.vue#L7-L13), [TablePager.vue:12-15](client/src/components/TablePager.vue#L12-L15) |
| Emitting events, and listening to them | [CustomFieldForm.vue:13](client/src/components/CustomFieldForm.vue#L13), [CustomFieldForm.vue:74-82](client/src/components/CustomFieldForm.vue#L74-L82), [FieldSelector.vue:85-93](client/src/components/FieldSelector.vue#L85-L93) |
| `v-model` on your own component (`defineModel`) | [ExtractionOptions.vue:6-8](client/src/components/ExtractionOptions.vue#L6-L8) used in [App.vue:104-109](client/src/App.vue#L104-L109); [TablePager.vue:7-10](client/src/components/TablePager.vue#L7-L10) used in [ResultsTable.vue:204](client/src/components/ResultsTable.vue#L204) |
| Slots: default and named, `$slots` | [AppCard.vue:24-30](client/src/components/AppCard.vue#L24-L30), filled in [App.vue:90-97](client/src/App.vue#L90-L97) |
| A slot passed only sometimes | [App.vue:133-134](client/src/App.vue#L133-L134) |
| A scoped slot (the child hands the parent a value) | [DropdownPanel.vue:74](client/src/components/DropdownPanel.vue#L74), used in [App.vue:136-140](client/src/App.vue#L136-L140) |
| A new `:key` to start a component afresh | [App.vue:169-170](client/src/App.vue#L169-L170) (why: [DocumentStatus.vue:6-9](client/src/components/DocumentStatus.vue#L6-L9)), [FieldSelector.vue:87](client/src/components/FieldSelector.vue#L87) |
| Several root elements | [RunAgainHint.vue:5-7](client/src/components/RunAgainHint.vue#L5-L7), [ResultsTable.vue:114](client/src/components/ResultsTable.vue#L114) |
| `<Teleport>` | [PrintView.vue:37](client/src/components/PrintView.vue#L37) (why: [PrintView.vue:4-6](client/src/components/PrintView.vue#L4-L6)) |
| `<TransitionGroup>` | [ColumnManager.vue:65-66](client/src/components/ColumnManager.vue#L65-L66), with its CSS at [main.css:1530](client/src/styles/main.css#L1530) |
| The same component inside its own slot (a list inside a list item) | [DocumentStatus.vue:44-60](client/src/components/DocumentStatus.vue#L44-L60), with the slot at [DocumentItem.vue:49](client/src/components/DocumentItem.vue#L49) |

### The page, lifecycle and elements

| Idea | Where |
|---|---|
| Creating the app | [main.js:7](client/src/main.js#L7) |
| `onMounted`, `onUnmounted` | [App.vue:31-36](client/src/App.vue#L31-L36) |
| Template refs (`useTemplateRef`) | [App.vue:62](client/src/App.vue#L62) with [App.vue:131](client/src/App.vue#L131), [SourceInput.vue:35](client/src/components/SourceInput.vue#L35) with [SourceInput.vue:109-110](client/src/components/SourceInput.vue#L109-L110) |
| Template refs inside `v-for` (an array) | [SourceInput.vue:19-21](client/src/components/SourceInput.vue#L19-L21), [ColumnManager.vue:18-20](client/src/components/ColumnManager.vue#L18-L20) |
| A `<details>` inside a `<details>`, each starting open or closed by its own rule | [DocumentStatus.vue:24-29](client/src/components/DocumentStatus.vue#L24-L29), used at [DocumentStatus.vue:35](client/src/components/DocumentStatus.vue#L35) and [DocumentStatus.vue:45](client/src/components/DocumentStatus.vue#L45) |
| `useId` for unique ids (labels, ARIA) | [AppCard.vue:14](client/src/components/AppCard.vue#L14), [SourceInput.vue:74-82](client/src/components/SourceInput.vue#L74-L82) |

### Composables and stores (Pinia)

| Idea | Where |
|---|---|
| A composable | [usePersistentRef.js:18](client/src/composables/usePersistentRef.js#L18), used in [fields.js:37-39](client/src/stores/fields.js#L37-L39) |
| A composable with lifecycle hooks | [usePrinting.js:31-40](client/src/composables/usePrinting.js#L31-L40), used in [App.vue:42](client/src/App.vue#L42) |
| A setup store (`defineStore`) | [meta.js:11-68](client/src/stores/meta.js#L11-L68) (the smallest one) |
| A store using other stores | [results.js:19-21](client/src/stores/results.js#L19-L21) |
| An async action that can be cancelled | [extraction.js:140-175](client/src/stores/extraction.js#L140-L175) |
| Asking the server again every second while something runs (polling), then stopping | [meta.js:41-55](client/src/stores/meta.js#L41-L55) |
| Work kept in a store, so it carries on whatever happens to the component that started it | [meta.js:58-65](client/src/stores/meta.js#L58-L65) (why: [BrowserSetup.vue:6-8](client/src/components/BrowserSetup.vue#L6-L8)) |
| Using stores in a component | [App.vue:21-22](client/src/App.vue#L21-L22), [ResultsTable.vue:12-13](client/src/components/ResultsTable.vue#L12-L13) |

### Around Vue

| Idea | Where |
|---|---|
| All the talking to the server in one file (`fetch`, `FormData`) | [api.js:29-38](client/src/api.js#L29-L38), [api.js:62-67](client/src/api.js#L62-L67) |
| Plain functions kept out of components, so they can be tested | [utils/records.js](client/src/utils/records.js), tested in [client/test/records.test.js](client/test/records.test.js) |
| Loading code only when it's needed (`import()`) | [exporters.js:104-108](client/src/utils/exporters.js#L104-L108) |
| Vite's proxy to the server | [vite.config.js:6-11](client/vite.config.js#L6-L11) |
| Screen readers: live regions, `aria-sort`, arrow keys between tabs | [App.vue:81](client/src/App.vue#L81), [ResultsTable.vue:149](client/src/components/ResultsTable.vue#L149), [SourceInput.vue:23-32](client/src/components/SourceInput.vue#L23-L32) |
| A dark theme and a print style | [main.css:52](client/src/styles/main.css#L52), [main.css:1629](client/src/styles/main.css#L1629) |

## Tests

`npm test` runs both sets with Node's built-in test runner. Nothing leaves your computer and nothing is charged:
links are fetched from a stand-in, and AI mode is tested against a fake Claude.

- **[server/test](server/test):**
  - dates, ages and cleaning values
  - reading labels, sections and several people
  - tables
  - every kind of source, links and the people data pages give search engines
  - pages built by JavaScript (with a stand-in for the browser engine)
  - following links: same site, `robots.txt`, the pauses and limits (with a fake site and a fake clock)
  - the API over HTTP
  - AI mode
- **[client/test](client/test):** merging duplicates, search and sort, downloads and copying, document statuses, linked
  pages grouped under their link.

## Not included

OCR without AI, editing values in the table, saving past results, accounts and logins, social media and sites that
need a login. DatFilter is built to run on
your own computer: it has no logins, so don't put it on a public server as it is.
