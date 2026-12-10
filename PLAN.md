# DatFilter: implementation plan

## Progress
- [x] **0. Setup**: plan saved, dependencies installed, library APIs confirmed
- [x] **1. Server core**: fields, dates/normalizers, text extraction, API
- [x] **2. Tables**: CSV, Excel, JSON
- [x] **3. Remaining sources**: PDF, Word, HTML, images, URLs, fallback, samples
- [x] **4. Vue I**: inputs, field selector, options, stores *(stop: Vue explainer)*
- [x] **5. Vue II**: results table, column order, download/export/print *(a stop after each step)*
  - [x] 5.1 The table: sort, search, ★ filter, merging duplicates, confidence, pages
  - [x] 5.2 Column order: drag a heading, or the Columns panel
  - [x] 5.3 Download (CSV, Excel, JSON), copy, print
  - [x] 5.4 Documents read, "run again" hint, finishing touches
- [x] **6. AI mode** *(stop: short explainer)*
- [x] **7. README, polish, full verification**
- [x] **8. Reading more of the web** *(a stop after each step)*
  - [x] 8.1 The people data pages give search engines (schema.org)
  - [x] 8.2 Pages built by JavaScript: a warning, then a browser engine set up from a button
  - [x] 8.3 Following links on the same site
  - [x] 8.4 README, PLAN and the full check

**Changes since the plan was approved**
- Excel: npm 12 refuses packages installed from URLs (`EALLOWREMOTE`), so SheetJS's CDN build can't be used. The app uses **read-excel-file** instead (maintained, on the npm registry). It reads `.xlsx` only. Old `.xls` and `.ods` files get a clear "save as .xlsx or .csv" message. Test fixtures use its companion **write-excel-file**.
- Tables, details settled while building:
  - Title rows above the header ("Staff list 2024") are skipped, and a header row repeated further down is ignored.
  - A two-column (or four-column) "Label | Value" sheet is read as a form, like text.
  - Dates and ages are guessed from a column's content only in tables without a header. Under an unknown header ("Joined", "Score") they're more likely other dates and numbers.
  - Columns with a known non-field header ("Remarks", "Company", "Account Number") or about someone else ("Referee", "Father's Name") aren't scanned for emails and phones.
  - Next-of-kin words steer a header: "Emergency Contact Phone" is the next of kin's phone, while "Next of Kin Address" isn't a collected field.
  - Nested JSON keys become readable column headers ("contact › email", "nextOfKin › phone"). Address objects are joined into one line.
  - "One person per document" mode applies to text and form-style sheets. A list table always gives one person per row.
- Other sources, details settled while building:
  - PDF: values typed into **fillable PDF forms** are read too (they aren't part of the page text). A page counts as scanned only when it has almost no text and images cover most of it; a PDF with no text at all goes to AI mode.
  - Web pages and Word: `mailto:` and `tel:` links keep the address or number their text hides; hidden elements, scripts and styles are skipped.
  - Links: besides blocking private addresses written in the link, every redirect is checked again before it is followed.
  - An unlabelled organisation mailbox (info@, support@, no-reply@…) gets low confidence: it stays next to a name but never becomes a person on its own (page footers).
  - Word-type fields (nationality, state of origin, occupation, relationship, religion, gender, marital status) refuse values that are emails or numbers, which catches values that landed in the wrong column.
  - A record's location is just "row 5": its source name already says which file and sheet ("contacts.xlsx › Members").
- Content beats names (found by testing pasted JSON, which only gave emails):
  - JSON, `.docx` and `.xlsx` are recognised by their content too, like PDF, HTML and images already were. A file without an extension, or JSON saved as `.txt`, is read by what it holds.
  - Text whose first lines all split into the same number of cells (comma, tab, `;` or `|`) is *probably* a table. That guess scores 1.5: it beats a vague MIME type but not an extension, so `notes.txt` stays text. Cells written as "Label: value" keep it text.
  - Pasted text goes through the same recognition (JSON, CSV/TSV, a web page's source only), so pasted JSON, JSON Lines, list items copied without their brackets, and spreadsheet cells become tables.
  - The document's note says when its content decided ("Recognised from its content as JSON.").
- Vue client, details settled while building:
  - AI mode remembered from an earlier visit falls back to rules when the server has no API key.
  - Ctrl+Enter (⌘+Enter on a Mac) runs the extraction from anywhere on the page.
  - On wide screens the results stay in view beside the inputs; on narrow screens the page scrolls to them when a run finishes.
  - Status messages are announced to screen readers through live regions that are always on the page.
- Phase 5, agreed on 4 Dec 2026 (the detailed plan is in the phase 5 plan file):
  - It grew: the **column order** can be changed (it is the order of the selected fields, so it is remembered), and results can be **downloaded** (CSV, Excel, JSON), **copied** and **printed**.
  - Downloads, copies and print-outs take what the table shows: search and ★ filter applied, columns in your order, every page.
  - Built in 4 steps, with a stop after each to try it and go through the Vue ideas.
  - Merging duplicates: same email (any case) or same phone (last 10 digits), unless the names clash; checked group against group, so a record without a name can't chain two people together. On by default; other values found are kept and shown on hover.
  - The whole pipeline (merge → ★ filter → search → sort → page) lives in `stores/results.js` over pure functions in `utils/records.js`, which have their own tests (`npm test` runs the server and client tests).
  - Column order, details settled while building (5.2): moving a column keeps your place in the table, even when it's sorted; no line is drawn where a drop wouldn't move anything; the Sources drop zone ignores anything that isn't files, so a column dragged across it isn't taken for one.
  - Download, copy and print, details settled while building (5.3):
    - Files are named `datfilter-YYYY-MM-DD` (decided on 5 Dec 2026, after the rename).
    - JSON keeps types: Age is a number, a missing value is `null`, "Found in" is a list. CSV, Excel, copy and print use the table's text.
    - The Export panel stays open after a download or copy and says what happened. Print… closes it.
    - The dark theme is for the screen only, so anything printed is black on white.
  - Documents and the "Run again" hint, details settled while building (5.4):
    - The documents list folds away under the summary line ("Found 73 people in 17 documents · 0.2 s · 1 needs AI · 1 error"). It starts open when a document couldn't be read or no one was found at all. On wide screens a long list scrolls inside itself, so the table keeps its room.
    - Badges: Read, Nothing found (an empty file, or a file read with no one in it), Can't read, Error, Needs AI. A file read with no one in it opens its preview by itself.
    - The list is made afresh for each run (a new `:key`), so every `<details>` starts open or closed by those rules, not as it was left.
    - The hint counts fields selected after the run, edited custom fields that are still selected, and changed options. Unticking a field or moving a column isn't a change. Sources added after the run aren't counted, as planned. When nothing can run (no sources), "Run again" is disabled and says why.
- AI mode, details settled while building (phase 6, 8 Dec 2026):
  - The answer's schema makes every field a **required plain string**, `""` when the document doesn't say. "String or null" counts as a union type, and the API allows at most 16 per request (and 24 optional fields): a full form plus custom fields has more.
  - The model is asked for the selected fields **plus the ones they're worked out from** (date of birth for age, first and last name for full name) and told never to work anything out itself. The server derives as in rules mode.
  - Built-in fields are described to the model by their label and usual labels only. Their descriptions were written for people ("Date of birth as YYYY-MM-DD") and would contradict "copy values as written". A custom field's own description and pattern are passed on.
  - `max_tokens` is **64 000** (not 32 000): answers are streamed, and an answer repeats every field name for each person. A part whose answer still doesn't fit is split in two and asked once more. An image or scan can't be split, so it gets an error.
  - A long text whose parts don't all succeed keeps the people from the parts that did, and says which parts failed. In "one person per document" mode the parts' answers are put back together into one person.
  - Where a value is written word for word in the text (case and spacing ignored) it gets **high** confidence and the line around it as its snippet; otherwise **medium**. So everything read from an image or scan has a dot. The hover text says which.
  - A document Claude declines gets the badge **AI declined** (counted with "can't be read"). When the fallback model read it instead, its note says so.
  - **Cancel reaches Anthropic:** when the browser goes away, the server aborts the AI requests still running and starts no more. While AI mode runs, the results say "Claude is reading your documents… This can take a minute or two."
  - `AI_EFFORT` accepts low, medium, high, xhigh and max; anything else counts as low.
- Phase 7, details settled while finishing (8 Dec 2026):
  - `README.md` covers running it, settings, AI mode (cost, what is sent, the refusal fallback), how it works, and a map of where each Vue idea is used, with links to the lines.
  - Its two how-to examples were run in a copy of the server before being written up, tests included: a built-in **Genotype** field and a **vCard** (`.vcf`) source.
  - `npm run dev` now runs the server **API-only** (`--api-only`). Before, port 3001 served whatever `client/dist` an earlier build had left, which looked like the app but was out of date. The server's own address now says where the app is, or that it needs building, instead of "Cannot GET /".
  - Node **22.12 or newer** (`engines` in `package.json`): concurrently 10 and Vite 8 need it.
  - The `/api/meta` test compares with the list of built-in fields instead of the number 17, so adding a field doesn't break it.
  - `npm run samples` writes the same content each time, but the Word, Excel and PDF files store the time they were written, so git sees them as changed.
- Phase 8, agreed on 8 Dec 2026 (the detailed plan is in the phase 8 plan file):
  - **Why:** the Links tab read only the page it was given. It missed the people data many sites give search engines, found nothing on pages built by JavaScript, and couldn't follow a staff list to each person's page.
  - **Decided:** read the schema.org people data; warn about JavaScript pages, then offer a browser engine that is downloaded only when you click **Set up** in the app (about 13 MB when Chrome or Edge is installed, over 100 MB otherwise); follow links on the same site only, one level deep, at most 30 pages per link, one request at a time, and never pages the site's robots.txt rules out. Social media and sites that need a login are left out.
  - **Sizes checked on npm:** `robots-parser` 0.1 MB and `playwright-core` 13.3 MB, neither with dependencies. `puppeteer` was turned down: it always downloads Chrome.
  - People data, details settled while building (8.1):
    - Both forms are read: JSON-LD blocks and microdata attributes. The properties become a table whose headings are field labels (`telephone` → Phone, `birthDate` → Date of birth, `jobTitle` → Occupation…), named "<page> › people data", one "person N" per row.
    - A person needs a name and at least one other detail, so a blog post's `author` with only a name isn't one. People inside a person (a spouse, a parent) are that person's details, not people of their own. Someone described both ways is listed once.
  - Pages built by JavaScript, details settled while building (8.2):
    - **Spotting one:** under 200 characters of text, plus an app element (`#root`, `#app`, `#__next`, `#__nuxt`, `#___gatsby`, `app-root`) that is empty or just says "Loading…" (under 20 characters), or a notice that JavaScript is needed, or under 20 characters of text and a script. An app element holding more was filled in by the site; a page that sent a people table or people data isn't flagged; `ld+json` blocks don't count as scripts.
    - Only a page where no one was found is marked: a link gets **Needs browser**, with advice that suits the engine's state; an uploaded or pasted page only gets a note, because the browser needs its address. In AI mode such an empty page isn't sent to Claude.
    - **The engine:** `server/src/browser/` (`engine.js` finds Chrome, Edge or Chromium and installs; `render.js` reads pages; `index.js` holds the setup's progress). `playwright-core` 1.65.2 goes into `browser-engine/` (ignored by git) through npm's own script run by Node, with npm's script settings removed so it doesn't install into the project. `BROWSER_PATH` in `server/.env` picks another browser.
    - `POST /api/browser/setup` accepts only JSON (another website can't send that without this server agreeing) and only from this computer; `GET /api/browser` reports progress, which the app asks for every second.
    - **Reading a page:** one shared browser, closed after a minute without work and when the server stops or restarts; a private window per page; images, video and fonts skipped; every request and WebSocket checked like a link, including where a site's name points (`checkAddress`). A redirect inside the page isn't seen by that check: Chrome's own protection for this computer and the local network covers it.
    - **Faster:** it waits from the moment the page's own scripts have run (DOMContentLoaded), then up to 5 s for its requests to settle, not for "load", which waits for other sites' analytics too. On TodoMVC's React demo that took a read from 12–23 s to 8–10 s on this connection.
    - Also fixed: "Recognised from its content as …" no longer appears when the type the website sent already said so, which was on every link.
    - **Checked for real** (9 Dec 2026): "Set up (13 MB)" downloaded 13.3 MB in 12–16 s and used the installed Chrome (no browser downloaded); TodoMVC's React demo was marked, then read; restarting the server and a minute idle both closed the engine's Chrome; deleting `browser-engine/` put the app back to "not set up".
  - Following links, details settled while building (8.3):
    - **Every link** is now checked for where its site's name points too, not just the browser's requests: `download()` in `url.js` runs `checkAddress` before the link and before each redirect. It also stops when the run is cancelled. (The check and the download look the name up separately, so a site that changes its answer in between isn't caught; Node's `fetch` gives no way to pin the address without another package.)
    - **Which links** (`pageLinks` in `sources/links.js`): `<a>` and `<area>`, from `<base href>` when there is one; the page's own links first, then those only in `nav`, `header` and `footer`. Left out: the same page (`#…`), `rel="nofollow"`, `mailto:` and other non-web links, links with a user name in them, and pictures, sound, video, archives, fonts, CSS, scripts and programs. Files that can hold people (PDF, Word, CSV, Excel) are followed and read like the links typed in.
    - **Same site:** the same host with or without `www.`, http or https. A followed page that redirects to another site, or to a page robots.txt rules out, isn't read: it shows as an error saying so.
    - **robots.txt** (`robots-parser` 3.1.2): read once per address (`https://example.com` and `http://example.com` each have their own), the first 500 KB, rules for `DatFilter` first, then `*`. A 4xx answer means no rules; a 5xx answer or none at all means no links on that site are followed, as RFC 9309 asks. It isn't paused for: it's one small file.
    - **Taking turns:** one queue per site for the whole run, so two links typed in on the same site share it. At least 1 s between requests, or the site's `Crawl-delay` up to 10 s. A page is claimed before the pause, so two links can't both read it; the links typed in are claimed first.
    - **Limits** (`config.follow`): 30 pages per link typed in, 2 minutes for all following in a run (the next page isn't started if its turn would come after that), and the browser engine reads followed pages built by JavaScript when it's ready. Only one level: the links of followed pages aren't followed.
    - **The note** on the link typed in: "Followed 8 links on this site. 1 link wasn't read because the site asks robots not to." Also said: links over the limit or out of time, a robots.txt that couldn't be read (with why), "It links to no other pages on this site", and pages already read for another link.
    - **In the app:** the checkbox sits under the list of links, so "they" is clear. The followed pages' documents carry `linkedFrom` and are listed in a group under their link (`DocumentItem.vue` is one line, used at both levels): "8 linked pages · 3 with people · 1 needs the browser · 1 error", open when one of them has a problem. Previews don't open by themselves for a followed page or the page that was followed: finding no one in a menu or an "About" page is expected. Only the outer list scrolls on wide screens.
    - "Following links was changed after this run" only counts when the run had links. Options saved before this step are kept, with following off.
    - **Checked** (9 Dec 2026): a fake college site through the real app in headless Chrome (27 checks: the checkbox and its help, remembered, the group and its words, robots.txt obeyed, pages a second apart, dark theme, a narrow screen, no console errors), and TodoMVC's home page for real: 30 links followed in 75 s, at least 1 s apart, 17 more over the limit, 9 apps marked Needs browser.
  - README and the full check (8.4, 10 Dec 2026):
    - `README.md` gained "Reads the web, within limits", a **Links** section (people data, following links and its limits, what is blocked) and a **Pages built by JavaScript** section (what is downloaded and how big, where it goes, how to remove it, how a page is read, who can start the setup), `BROWSER_PATH`, the new folders, and rows in the Vue map for the panel's states, the polling, work kept in a store, the list inside a list item and the `<details>` inside a `<details>`. Phase 8 had moved the lines of 10 links in the map; all 108 links were checked against the code.
    - **`npm audit`** reports 4 moderate advisories published in December 2026 for `css-what` 6.2.2, which cheerio 1.2.0 (its newest release) still uses. They are about parsing or rebuilding CSS selectors written by someone else. DatFilter only gives cheerio selectors written in its own code, and pages are parsed as HTML, not as selectors, so none can be reached. npm's suggested fix would go back to cheerio 0.22 (2016), and forcing `css-what` 8.1 under cheerio skips two major versions, so cheerio stays as it is until it ships a release with the fix.
    - **The full check**, on a clean copy made from git's file list (`npm ci`, so the lock file was tested too), with the production build: 193 tests; the samples through the API (73 people in 13 documents, the same as the project's); steps 1–3 gave the same reports as before, apart from today's date; step 4 34/34; AI mode 25/25; the JavaScript-page panel 28/28; following links 27/27; and the real browser engine read TodoMVC's React demo in 11.7 s.
    - The 8.2 stand-in server needed made-up DNS too: since 8.3, every link's name is looked up first, so its made-up sites were refused (as they should be).
- Renamed **DatFilter** on 4 Dec 2026, after step 5.1:
  - Moved from `project1\vue` to `project1\DatFilter` with a fresh git repository. The first attempt had committed `node_modules`, because there was no `.gitignore` yet.
  - The new `.gitignore` leaves out `node_modules/`, `dist/` and `.env` files, so dependencies are reinstalled with `npm install` and builds are rebuilt with `npm run build`.
  - Settings saved in the browser now start with `datfilter:v1:`, so field choices made before the rename start fresh once.
  - Wording about the data itself ("Extract bio data", "Basic bio data", the samples) keeps the words "bio data".

## Context
A personal learning project to get hands-on with Vue.js. It also serves someone who needs to pull bio data out of assorted material. The app takes data from **any** source: uploaded files of any type, pasted text, or links. It lets the user **choose which fields matter** (built-in or custom) and returns a clean, searchable, exportable table of people.

Data sources are still undecided, so nothing may be biased toward particular formats. Reading a new source should mean adding one small adapter file, and unknown formats should degrade gracefully instead of failing.

Folder: `Documents\project1\DatFilter`, first called `vue` (it started empty apart from three placeholder `package.json` files: root, `server/`, `client/`; nothing installed).

## Decisions (agreed)
- **JavaScript** (not TypeScript), Vue 3 `<script setup>` Composition API, **Pinia** for shared state, **hand-written CSS** (no UI library).
- **Rules extractor is the default** (free, offline). An **optional AI extractor** (Claude) ships now but is disabled until `ANTHROPIC_API_KEY` is set in `server/.env`.
- Built-in fields include **state of origin, religion and next of kin** (17 fields in total, listed below).
- **Way of working:** server phases 1–3 run back to back, ending with a short summary. Each Vue phase (4, 5, 6) **ends with a stop** where I explain the Vue concepts it introduced, pointing at the exact files and lines, before continuing.
- The first execution step copies this plan to `PLAN.md` with checkboxes, updated as phases finish.

## Pipeline
```
inputs (files · pasted text · URLs)
  └─▶ source adapters ──▶ Documents { kind: text | table | visual }
        └─▶ extractor (rules | ai) + selected fields + options ──▶ Records
              └─▶ browser: merge duplicates → required-field filter → search → sort → export
```
- **Server** (Node 24, Express 5): file parsing, URL fetching, extraction. Keeps the API key off the browser and avoids cross-origin limits on fetching URLs.
- **Browser** (Vue): inputs, field selection, and everything that happens after extraction. Results are instant, and the results pipeline is good practice with `computed`.
- **Privacy:** files are processed in memory only (multer memory storage), and nothing is written to disk. Results live only in the open tab; only settings and field choices go to localStorage. The server binds to `127.0.0.1`.

## Data contracts (shared by every part)
- **Document:** `{ id, name, sourceType, kind, text? , table?: { headers, rows, hasHeader, sheet? }, visual?: { mediaType, base64 }, meta }`. One input can yield several documents (Excel sheets; HTML/Word tables plus body text).
- **Record:** `{ id, documentId, sourceName, location ('row 5' | 'Sheet1, row 5' | 'lines 10–18'), values: { [fieldKey]: { value, confidence: high|medium|low, method: label|column|pattern|nlp|heuristic|derived|ai, snippet } } }`
- **Field definition** (server `fields/builtins.js`): `{ key, label, group, description, type, aliases[], patterns?[], normalize(raw, ctx), derive?: { from[], compute }, identity? }`. It is serialized to the client without functions or regexes.
- **Custom field** (from the client): `{ key: 'custom_<slug>', label, keywords[], pattern?, description? }`. The server builds a field definition from it: aliases = label + keywords; the regex is validated, with a length cap and a clear warning if invalid.

## Built-in fields (17)
| Group | Field | Example labels / column headers it recognises | Notes |
|---|---|---|---|
| Identity | Full name | name, full name, names, applicant/candidate/student name | built from first + last if missing; titles (Mr/Mrs/Dr/Engr/Chief…) stripped; ALL CAPS → Title Case |
| | First name | first name, given name(s), forename, other names | derived from full name (low confidence) |
| | Last name | last name, surname, family name | derived from full name (low) |
| Contact | Email | email, e-mail, email address | also found unlabelled |
| | Phone | phone, mobile, tel, telephone, GSM, WhatsApp, contact number | unlabelled only if it starts with + or 0 and has 10–15 digits; keeps the leading + |
| | Address | address, home/residential/contact/permanent address | |
| Personal | Age | age | "32 years old", "aged 32", "32 yrs"; derived from date of birth |
| | Date of birth | date of birth, DOB, D.O.B, birth date, born | output `YYYY-MM-DD`; day-first/month-first option for ambiguous dates |
| | Gender | gender, sex | Male / Female canonical, others kept |
| | Marital status | marital status, civil status | Single / Married / Divorced / Separated / Widowed |
| | Nationality | nationality, citizenship | |
| | State of origin | state of origin, home state, origin | |
| | Religion | religion, faith | Christianity / Islam / Traditional canonical, others kept |
| Work | Occupation | occupation, profession, job title, position, designation | |
| Next of kin | Next of kin | next of kin, NOK, next of kin name | |
| | Next of kin relationship | relationship to next of kin (and plain "Relationship" inside a next-of-kin section) | |
| | Next of kin phone | next of kin phone/number, NOK phone | |

**Presets:**
- Basic bio data (the default): full name, email, phone, age
- Contact details: full name, email, phone, address
- Full bio-data form: everything except first and last name
- Everything

## Sources (`server/src/sources/`)
- **Adapter contract:** `{ id, label, extensions[], mimeTypes[], sniff?(buffer), read(input) → Document[] }`. The registry (`index.js`) scores each adapter: sniff sure (magic bytes, valid JSON) 3, extension 2, sniff 'maybe' (looks like a table) 1.5, MIME type 1. The highest score wins.
- **Fallback:** if no adapter matches, the input is decoded as text when it looks like text (UTF-8/UTF-16 BOM aware, few control or replacement characters). Otherwise it gets the per-document status `unsupported` with a clear message, and never crashes the request.
- **Adapters:**
  - `text` (.txt .md .log .eml …)
  - `csv` (.csv .tsv; papaparse, delimiter detected automatically)
  - `excel` (.xlsx via **read-excel-file**; one table per non-empty sheet; `.xls`/`.ods` get a "save as .xlsx or .csv" message)
  - `json` (finds the first array of objects, nested ones included, and flattens keys like `contact.email`; a single object becomes one row; anything else becomes text)
  - `pdf` (unpdf `getDocumentProxy` + `extractText({ mergePages: true })`, page cap, `maxImageSize` cap; with **no text layer** it becomes a `visual` document that only AI mode can read)
  - `docx` (mammoth `convertToHtml`, then the HTML adapter, so Word tables survive)
  - `html` (cheerio; drops script and style, keeps line breaks between block elements; classifies tables, below; schema.org people become their own table, `structured.js`)
  - `image` (.png .jpg .jpeg .webp .gif becomes a `visual` document for AI mode, 5 MB cap)
- **HTML/Word tables:** a *key-value* table (mostly field labels in the first column, 2 or 4 columns) becomes `Label: value` text lines. A *records* table (header row) becomes a table document. Anything else becomes text.
- **Shared table helper:**
  - Detects whether the first row is a header: no cell looks like an email, phone or date, and either some cell matches a field alias or every cell is short and non-numeric.
  - Headerless tables get `Column 1..n`.
- **URLs:**
  - http/https only, 15 s timeout, 10 MB cap, at most 5 redirects.
  - Rejects `localhost` and private-IP hosts given as literals, and names that point to them (a DNS lookup), before the link and each redirect.
  - With **Also read the pages they link to**, the pages it links to on the same site are read too (`links.js`; see phase 8.3).
  - Routed by response `Content-Type`, then by the URL's extension.
  - A page built by JavaScript (`looksBuiltByScript` in `html.js`) is read again with the browser engine when it's set up (`server/src/browser/`); otherwise its status is `needs-browser`.
- **Pasted text** is named "Pasted text" and recognised by its content (JSON, CSV/TSV, a web page's source); anything else becomes a `text` document.
- **Limits** live in `server/src/config.js`: 20 files of up to 20 MB each, 2 M pasted characters, 10 URLs (30 linked pages each, 2 minutes of following per run), 500 PDF pages, 50 k table rows.

## Rules extractor (`server/src/extract/rules/`)
**Tables (`table.js`):**
- Each header is matched to a field: an exact alias match first, then the longest alias contained as whole words ("Applicant's Email Address" → email; "Next of Kin Phone" → next of kin phone). Both give **high** confidence.
- Columns still unmapped are profiled on up to 200 cells. If ≥70% are valid emails, phones or dates, the column is mapped with **medium** confidence. A names column scores medium or low. An age column needs a headerless table, ≥90% integers from 1–120, and must not be a 1, 2, 3… index; it scores low.
- When the fields you selected come from the column headers, any missing values are taken from the cells by pattern instead, at medium confidence.
- First + last name columns combine into a full name. Each row becomes one record (location "row N" / "Sheet, row N").

**Text (`text.js`, `labels.js`, `patterns.js`, `names.js`):**
- **Labelled values:** one combined regex over all active aliases, longest first, with Unicode word boundaries, followed by a separator (`:` `=` dash, dotted leaders, tab). The scan handles three layouts:
  - several labels on one line (`Name: X    Age: 32`): each value stops at the next label, a tab or 3+ spaces
  - a label alone on a line, with the value on the next line
  - `Next of Kin: Mary Okafor (Mother), 0803…`, split into name, relationship and phone
- **Sections:**
  - "Next of kin" / "Emergency contact" headings switch generic labels (Name, Phone, Relationship) to the next-of-kin fields.
  - "Referees / References / Guarantor / Parent/Guardian" sections are skipped, so those people neither merge into nor split the main record.
  - Any other heading-like line returns to normal.
- **Unlabelled patterns:** emails; phones; age phrases; "born on <date>"; custom regex fields.
- **Names without a label:**
  - "my name is …" or a title prefix (Mr/Mrs/Dr/Engr…), medium confidence
  - the **compromise** NLP library on each block, medium
  - a name-like first line of a block that also contains an email, phone or label (2–4 capitalised words, with a stoplist of CV headings), low
  - compromise is English-centric; labels and heuristics cover forms with African names.
- **Several people in one document:**
  - *Auto mode:* inside a block, a repeated high-confidence field with a different value starts a new record. Neighbouring blocks merge unless they conflict.
  - *One-person-per-document mode:* the best value per field wins.
- **Post-processing:**
  - Derived fields (age from date of birth; full name from first + last; first and last from full name) are computed. The fields they depend on are extracted even when not selected. Derived values inherit the lowest confidence of their inputs.
  - Output is limited to the selected fields, and records whose values are all low-confidence are dropped.
- **`server/src/lib/`:**
  - `dates.js`: ISO dates, d/m/y with `/ - .`, 2-digit years, month names ("12th of March, 1990", "March 12, 1990"), validation of real dates in the 1900–today range, and an age calculation with an injectable "today" for tests.
  - `normalize.js`: helpers for names, phones, emails, canonical values and title case.

## AI extractor (optional, `server/src/extract/ai.js`)
- Enabled only when `ANTHROPIC_API_KEY` is set. `server/.env` also supports `ANTHROPIC_MODEL` (default `claude-opus-5-5`) and `AI_EFFORT` (default `low`, which suits extraction).
- Text documents are split into ~60 k-character chunks on line boundaries, never silently truncated. Images are sent as image blocks and scanned PDFs as document blocks. **Tables keep using column matching**: they're already structured, and sending them to AI would be costly. The UI says this.
- Request: `client.beta.messages.stream({ model, max_tokens: 64000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort, format: { type: 'json_schema', schema } }, system, messages }, { signal }).finalMessage()`. Thinking is left at the model default (adaptive).
  - **Refusal fallback is on**: if the model declines, the API reruns the request on Anthropic's recommended fallback model.
- The schema is built from the selected fields (and the fields they're derived from): `{ records: [{ <key>: string }] }`, `""` meaning "not stated", with `additionalProperties: false` and every key required.
- The prompt tells the model to extract only explicitly stated values, never infer, and make one record per subject person, with referees and guarantors excluded.
- `stop_reason` is checked:
  - `refusal` (after the fallback, if any, declined too): the document gets status `declined`, shown as "AI declined"
  - `max_tokens`: the chunk is split and retried once
- All text blocks of the answer are joined before parsing: when the fallback takes over part-way through a streamed answer, the rest comes in a second text block.
- SDK typed errors become per-document messages (bad key, rate limited, …). At most 3 documents are processed at once.
- Each value goes through the same `normalize()` as the rules extractor. Confidence is **high** if the value appears verbatim in the source, otherwise medium; method is `ai`. Server-side derivations (such as age) still apply.
- When AI mode is selected, the UI shows a one-line notice that document contents are sent to Anthropic's API, since this is personal data.
- Execution starts by confirming the SDK 1.x method names in `node_modules`.

## API
- `GET /api/meta` returns `{ fields, presets, sources: [{ id, label, extensions }], ai: { available, model }, browser: { state, engine, downloadMB, browserDownload, step, message }, limits }`.
- `GET /api/browser` returns the browser engine's status; `POST /api/browser/setup` (JSON only, from this computer only) starts setting it up.
- `POST /api/extract` (multipart) takes `files[]` plus a `payload` JSON with `{ text, urls[], fields[], customFields[], options: { mode: rules|ai, recordMode: auto|single, dateOrder: DMY|MDY, followLinks: boolean } }`. It returns `{ documents: [{ id, name, sourceType, url, linkedFrom, kind, status: ok|empty|unsupported|error|needs-ai|needs-browser|declined, message, recordCount }], records, warnings, stats }`.
- A failure in one document never fails the whole request. Errors return 400 for invalid input and 413 for files that are too large; Express 5 forwards errors from async handlers automatically.
- In production (`npm start`) the server also serves `client/dist`, using the Express 5 catch-all `'/{*splat}'`. Port 3001, host 127.0.0.1. Under `npm run dev` it serves only the API: Vite serves the app.

## Vue client (`client/src/`)
- `main.js` (createApp + Pinia), `App.vue`: a two-column layout (input and fields on the left, results on the right) that stacks on narrow screens.
- `api.js`: `getMeta()`, `getBrowserStatus()`, `setUpBrowser()`, and `extract()` using FetchAPI + FormData, an AbortController for cancel, and friendly error messages.
- `composables/usePersistentRef.js`: a ref synced to localStorage through a deep `watch`, with versioned keys and safe parsing.
- **Stores** (setup-style `defineStore`):
  - `stores/meta.js`: what the server offers (fields, AI, limits) and the browser engine's state, asked for every second while it's being set up.
  - `stores/fields.js`: built-in fields from meta, custom fields, selected keys (order = column order), required keys, presets, select all/none. All persisted.
  - `stores/extraction.js`: inputs (files, pasted text, URLs), options (persisted), run/cancel/reset, status and error, documents, records, and what the last run used (for the "Run again" hint).
  - `stores/results.js`: what the table shows: columns in your order, then merge → ★ filter → search → sort → page.
- **Components:**
  - `AppCard.vue` (slots)
  - `SourceInput.vue` (Files with drag-and-drop / Paste / Links tabs; any file type accepted; "Also read the pages they link to")
  - `FieldSelector.vue` (grouped checkboxes, presets, ★ required toggles, custom-field list)
  - `CustomFieldForm.vue` (v-model, live regex validation, emits)
  - `ExtractionOptions.vue` (mode, with AI greyed out when unavailable; record mode; date order)
  - `DocumentStatus.vue` (the documents, with the pages read by following a link grouped under it; server warnings) and `DocumentItem.vue` (one line per document: a badge, how it was read, people found, note, message, preview)
  - `BrowserSetup.vue` (shown when pages need the browser: why, the size, where it goes, **Set up** / **Not now**, progress, **Run again**)
  - `RunAgainHint.vue` ("Gender was selected after this run…" and a Run again button)
  - `ResultsToolbar.vue` (search, merge-duplicates toggle, "Showing X–Y of Z · N hidden: missing a ★ field")
  - `ResultsTable.vue` (sortable headers with `aria-sort`, columns dragged by their grip) and `TablePager.vue`
  - `ValueCell.vue` (confidence dot; tooltip with method and snippet)
  - `DropdownPanel.vue` (a button and a panel, reused by `ColumnManager.vue` and `ExportMenu.vue`)
  - `ExportMenu.vue` (download CSV / Excel / JSON, copy, Print…) and `PrintView.vue` (teleported into `<body>` while printing; `composables/usePrinting.js`)
- `utils/records.js` holds pure functions: `mergeDuplicates` (same email or phone), `splitByRequired`, `searchRows`, `sortRows`, `moveKey`.
- `utils/documents.js` puts the server's document statuses into plain words and works out what changed since a run (`changesSinceRun`).
- `utils/exporters.js` holds `toCSV`, `toJSON`, `toXlsx` (loads the Excel writer on first use), `toClipboard`, and the download helpers. Cells starting with `= + - @` get a `'` in front so spreadsheets can't run them as formulas; plain numbers such as +2348031234567 are left alone.
- `styles/main.css` has CSS variables, light and dark themes, focus styles, and labelled inputs.
- Vite dev server on 5173 proxies `/api` to `127.0.0.1:3001`.

## Layout
```
DatFilter/  package.json (workspaces, scripts: dev | build | start | test | samples)  PLAN.md  README.md
├─ server/  src/{index.js, app.js, config.js, fields/, sources/, extract/{index.js, rules/, ai.js}, lib/}
│           test/*.test.js   scripts/make-samples.js   .env.example
└─ client/  index.html  vite.config.js  src/{main.js, App.vue, api.js, stores/, components/, composables/, utils/, styles/}
```
- **Dependencies:**
  - server: express, multer, papaparse, read-excel-file, mammoth, unpdf, cheerio, compromise, @anthropic-ai/sdk, dotenv
  - server dev: pdf-lib, docx and write-excel-file, to generate test fixtures and samples (no binaries committed)
  - client: vue, pinia, write-excel-file (the Excel download)
  - client dev: vite, @vitejs/plugin-vue, read-excel-file (reads the Excel download back in a test)
  - root: concurrently
  - Pinia 4 and Vite 8 APIs are checked right after install.

## Phases and checkpoints
0. Copy this plan to `PLAN.md`; finish the package.json files; install; confirm library APIs (Pinia 4, SDK 1.x streaming, compromise).
1. **Server core:** config, field definitions (17 + custom builder), `dates` and `normalize`, the text/paste source, the rules text extractor (labels, sections, patterns, names, grouping, derivations), the Express app with `/api/meta` and `/api/extract`. Tests.
2. **Tables:** the table helper, CSV/Excel/JSON adapters, and the table extractor (header mapping, profiling, combined names). Tests.
3. **Remaining sources:** PDF, DOCX, HTML, images, URL fetching, unknown-type fallback, limits and errors; `npm run samples` (fictional people, example.com emails); API tests. → Short summary.
4. **Vue I:** shell, `AppCard`, `SourceInput`, `FieldSelector`, `CustomFieldForm`, `ExtractionOptions`, stores, persistence, and a Run button showing the record count. → **STOP: Vue explainer.**
5. **Vue II:** `ResultsTable`, `ValueCell`, `DocumentStatus`, search, sort, required filter, merge, export. → **STOP: Vue explainer.**
6. **AI mode:** `ai.js`, visual documents, UI toggle and notice, tests with a stubbed client. → **STOP: short explainer.**
7. **README:** how to run it, add a source or field, and a map of where each Vue concept appears; polish; full verification.

## Verification
- `npm install`, then `npm test`. Covers:
  - dates and age
  - normalizers
  - label scanning (two per line, label on its own line, sections for next of kin and referees, multi-person splitting, single mode)
  - table mapping (aliases, profiling, headerless, combined names)
  - every adapter, including the binary-unsupported fallback
  - `/api/extract` end to end over multipart with Node's built-in fetch, FormData and Blob
  - AI schema and post-processing with a stub
- `npm run samples` and `npm run dev`, then curl `GET /api/meta` and `POST /api/extract` with each sample and check the records and per-document statuses.
- `npm run build` (Vite build must succeed), then `npm start` and use http://localhost:3001 to check:
  - preset changes columns
  - a custom field gets extracted
  - all sample types upload
  - search, required filter, merge duplicates
  - CSV opens cleanly
  - reloading keeps the field choices
- AI mode: with no key, `/api/meta` reports `ai.available: false` and the toggle is disabled. If you add a key later, run one sample through it.

## Not in scope (possible later)
OCR without AI (tesseract.js), editing cells in the table, saving extraction history, database storage, logins and deployment, `git init` (only if you ask).
