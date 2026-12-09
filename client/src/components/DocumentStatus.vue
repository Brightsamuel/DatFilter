<script setup>
// What happened to each document in the last run: a badge, how it was read, how
// many people were found, its note and messages, and a preview of what was read.
// Pages built by JavaScript get the browser engine offered below the list.
//
// App gives this component a new :key for each run, so Vue throws the old one away
// and makes a fresh one. That's why plain constants are enough below (setup runs
// once per component, so once per run), and why every <details> starts open or
// closed by the rules below rather than as you left it after the last run.
import { useExtractionStore } from '../stores/extraction.js';
import { documentStatus, documentTallies, foundNoOne, hasProblem, readAs, runSummary, webLink } from '../utils/documents.js';
import { formatDuration, plural } from '../utils/format.js';
import BrowserSetup from './BrowserSetup.vue';

const extraction = useExtractionStore();
const { documents, records, stats } = extraction.result;

const summary = `${runSummary(extraction.result)} · ${formatDuration(stats.ms)}`;
const tallies = documentTallies(documents); // "1 needs AI", "2 errors"…
/** Pages built by JavaScript: the browser engine is offered for them. */
const needBrowser = documents.filter((doc) => doc.status === 'needs-browser').length;
/** The list starts open when a document couldn't be read, or no one was found at all. */
const startOpen = documents.some(hasProblem) || records.length === 0;

/** One line per document, ready for the template. */
const items = documents.map((doc) => {
  const how = readAs(doc);
  const people = doc.recordCount > 0 && plural(doc.recordCount, 'person', 'people');
  const status = documentStatus(doc);
  return {
    doc,
    status,
    link: webLink(doc),
    details: [how && `read as ${how}`, people].filter(Boolean).join(' · '), // "read as a table · 6 people"
    // Errors and unreadable files say so in colour; "needs AI" is advice, so it stays plain.
    messageClass: status.tone === 'error' || status.tone === 'warning' ? `text-${status.tone}` : null,
    previewOpen: foundNoOne(doc), // read, but no one in it: what was read may show why
  };
});
</script>

<template>
  <section class="documents" aria-label="Documents read">
    <details class="documents__details" :open="startOpen">
      <summary class="documents__summary">
        <span class="results-summary">{{ summary }}</span>
        <span v-for="tally in tallies" :key="tally.key" :class="`documents__tally documents__tally--${tally.tone}`">
          · {{ tally.text }}
        </span>
      </summary>

      <ul class="document-list">
        <li v-for="item in items" :key="item.doc.id" class="document">
          <span :class="`doc-badge doc-badge--${item.status.tone}`">{{ item.status.label }}</span>
          <div class="document__body">
            <p class="document__title">
              <a v-if="item.link" :href="item.link" target="_blank" rel="noopener noreferrer" class="document__name">
                {{ item.doc.name }}<span class="visually-hidden"> (opens in a new tab)</span>
              </a>
              <span v-else class="document__name">{{ item.doc.name }}</span>
              <span v-if="item.details" class="muted"> · {{ item.details }}</span>
            </p>
            <p v-if="item.doc.message" class="document__message" :class="item.messageClass">{{ item.doc.message }}</p>
            <p v-if="item.doc.note" class="document__note">{{ item.doc.note }}</p>
            <details v-if="item.doc.preview" class="document__preview" :open="item.previewOpen">
              <summary>Preview</summary>
              <pre>{{ item.doc.preview }}</pre>
            </details>
          </div>
        </li>
      </ul>
    </details>

    <BrowserSetup v-if="needBrowser" :count="needBrowser" />

    <ul v-if="extraction.warnings.length" class="notice notice--info">
      <li v-for="warning in extraction.warnings" :key="warning">{{ warning }}</li>
    </ul>
  </section>
</template>
