<script setup>
// What happened to each document in the last run: a line each (DocumentItem), the
// pages read by following a link grouped under that link, and server warnings.
// Pages built by JavaScript get the browser engine offered below the list.
//
// App gives this component a new :key for each run, so Vue throws the old one away
// and makes a fresh one. That's why plain constants are enough below (setup runs
// once per component, so once per run), and why every <details> starts open or
// closed by the rules below rather than as you left it after the last run.
import { useExtractionStore } from '../stores/extraction.js';
import { documentTallies, groupLinkedPages, hasProblem, linkedPagesSummary, runSummary } from '../utils/documents.js';
import { formatDuration } from '../utils/format.js';
import BrowserSetup from './BrowserSetup.vue';
import DocumentItem from './DocumentItem.vue';

const extraction = useExtractionStore();
const { documents, records, stats } = extraction.result;

const summary = `${runSummary(extraction.result)} · ${formatDuration(stats.ms)}`;
const tallies = documentTallies(documents); // "1 needs AI", "2 errors"…
/** Pages built by JavaScript: the browser engine is offered for them. */
const needBrowser = documents.filter((doc) => doc.status === 'needs-browser').length;
/** The list starts open when a document couldn't be read, or no one was found at all. */
const startOpen = documents.some(hasProblem) || records.length === 0;

/** The documents, each with the linked pages read from it: a group closed unless one of them has a problem. */
const entries = groupLinkedPages(documents).map(({ doc, linked }) => ({
  doc,
  linked: linked && { docs: linked, ...linkedPagesSummary(linked), open: linked.some(hasProblem) },
}));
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
        <DocumentItem v-for="entry in entries" :key="entry.doc.id" :doc="entry.doc" :followed="Boolean(entry.linked)">
          <details v-if="entry.linked" class="document__linked" :open="entry.linked.open">
            <summary>
              {{ entry.linked.text }}
              <span
                v-for="tally in entry.linked.tallies"
                :key="tally.key"
                :class="`documents__tally documents__tally--${tally.tone}`"
              >
                · {{ tally.text }}
              </span>
            </summary>
            <ul class="document-list" :aria-label="`Pages linked from ${entry.doc.name}`">
              <DocumentItem v-for="doc in entry.linked.docs" :key="doc.id" :doc="doc" />
            </ul>
          </details>
        </DocumentItem>
      </ul>
    </details>

    <BrowserSetup v-if="needBrowser" :count="needBrowser" />

    <ul v-if="extraction.warnings.length" class="notice notice--info">
      <li v-for="warning in extraction.warnings" :key="warning">{{ warning }}</li>
    </ul>
  </section>
</template>
