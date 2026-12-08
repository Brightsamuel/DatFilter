<script setup>
// The page: inputs on the left (sources, fields, options, run), results on the right.
import { computed, onMounted, onUnmounted, useTemplateRef, watch } from 'vue';
import AppCard from './components/AppCard.vue';
import ColumnManager from './components/ColumnManager.vue';
import DocumentStatus from './components/DocumentStatus.vue';
import DropdownPanel from './components/DropdownPanel.vue';
import ExportMenu from './components/ExportMenu.vue';
import ExtractionOptions from './components/ExtractionOptions.vue';
import FieldSelector from './components/FieldSelector.vue';
import PrintView from './components/PrintView.vue';
import ResultsTable from './components/ResultsTable.vue';
import ResultsToolbar from './components/ResultsToolbar.vue';
import RunAgainHint from './components/RunAgainHint.vue';
import SourceInput from './components/SourceInput.vue';
import { usePrinting } from './composables/usePrinting.js';
import { useExtractionStore } from './stores/extraction.js';
import { useMetaStore } from './stores/meta.js';
import { documentTallies, runSummary } from './utils/documents.js';

const meta = useMetaStore();
const extraction = useExtractionStore();

/** Ctrl+Enter (⌘+Enter on a Mac) runs the extraction from anywhere on the page. */
function onShortcut(event) {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.defaultPrevented) return;
  event.preventDefault();
  extraction.run();
}

// Lifecycle hooks: run code when the component appears on the page and when it goes away.
onMounted(() => {
  meta.load();
  window.addEventListener('keydown', onShortcut);
});
onUnmounted(() => window.removeEventListener('keydown', onShortcut));

/** The table is on show: the tools in the Results header only appear with it. */
const hasTable = computed(() => extraction.status === 'done' && extraction.records.length > 0);

// Print… in the Export menu, and Ctrl+P: the print view is added while printing.
const { printing, print } = usePrinting();

/** What the spinner says. Claude takes longer than the rules, so it says so. */
const runningText = computed(() =>
  extraction.runningMode === 'ai' ? 'Claude is reading your documents…' : 'Reading your documents…',
);

/** Read aloud by screen readers when it changes (see the live region in the template). */
const announcement = computed(() => {
  if (extraction.status === 'running') return runningText.value;
  if (extraction.status === 'done' && extraction.result) {
    // "Found 12 people in 3 documents. 1 needs AI."
    const tallies = documentTallies(extraction.documents).map((t) => t.text);
    return [runSummary(extraction.result), ...tallies].join('. ') + '.';
  }
  return '';
});

// On narrow screens the results are below everything else: bring them into view
// when a run finishes. flush: 'post' waits until Vue has updated the page.
const resultsColumn = useTemplateRef('resultsColumn');
watch(
  () => extraction.status,
  (status) => {
    const column = resultsColumn.value;
    if ((status === 'done' || status === 'error') && column && column.getBoundingClientRect().top > window.innerHeight) {
      column.scrollIntoView({ block: 'start' });
    }
  },
  { flush: 'post' },
);
</script>

<template>
  <header class="app-header">
    <h1 class="app-header__title">DatFilter</h1>
    <p class="muted">Pull names, emails, phone numbers and more out of any document.</p>
  </header>

  <p class="visually-hidden" aria-live="polite">{{ announcement }}</p>

  <div v-if="meta.status === 'error'" class="notice notice--error app-banner" role="alert">
    <span>{{ meta.error }}</span>
    <button type="button" class="button" @click="meta.load()">Try again</button>
  </div>

  <main class="layout">
    <div class="layout__inputs">
      <AppCard :step="1" title="Sources">
        <template #actions>
          <button v-if="extraction.inputCount" type="button" class="button button--quiet" @click="extraction.clearInputs()">
            Clear all
          </button>
        </template>
        <SourceInput />
      </AppCard>

      <AppCard :step="2" title="Fields">
        <FieldSelector />
      </AppCard>

      <AppCard :step="3" title="Options">
        <ExtractionOptions
          v-model:mode="extraction.options.mode"
          v-model:record-mode="extraction.options.recordMode"
          v-model:date-order="extraction.options.dateOrder"
          :ai="meta.ai"
        />
      </AppCard>

      <div class="run-bar">
        <button v-if="extraction.status === 'running'" type="button" class="button button--large" @click="extraction.cancel()">
          Cancel
        </button>
        <button
          v-else
          type="button"
          class="button button--primary button--large"
          :disabled="!extraction.canRun"
          @click="extraction.run()"
        >
          Extract bio data
        </button>
        <p class="muted small" aria-live="polite">
          {{ extraction.blocker || 'Tip: Ctrl+Enter runs it from anywhere.' }}
        </p>
      </div>
    </div>

    <div ref="resultsColumn" class="layout__results">
      <AppCard title="Results">
        <!-- A slot can be passed conditionally: without a table, the header has no actions. -->
        <template v-if="hasTable" #actions>
          <!-- DropdownPanel hands `close` to its content through a scoped slot. -->
          <DropdownPanel label="Columns">
            <template #default="{ close }">
              <ColumnManager @done="close()" />
            </template>
          </DropdownPanel>
          <DropdownPanel label="Export">
            <template #default="{ close }">
              <!-- ExportMenu emits "print": close the panel (focus goes back to Export), then print. -->
              <ExportMenu @print="close(); print()" />
            </template>
          </DropdownPanel>
        </template>

        <div v-if="extraction.status === 'running'" class="placeholder">
          <span class="spinner" aria-hidden="true" />
          <p>{{ runningText }}</p>
          <p v-if="extraction.runningMode === 'ai'" class="muted small">
            This can take a minute or two. Cancel stops the requests to Anthropic too.
          </p>
        </div>

        <div v-else-if="extraction.status === 'error'" class="notice notice--error" role="alert">
          {{ extraction.error }}
        </div>

        <div v-else-if="!extraction.result" class="placeholder">
          <p>Add some sources, choose your fields, then press <strong>Extract bio data</strong>.</p>
          <p class="muted small">
            Want something to try? Add the files in the <code>samples</code> folder: made-up people, one file of each kind.
          </p>
        </div>

        <template v-else>
          <!-- A new key for each run: Vue replaces the component instead of updating it. -->
          <DocumentStatus :key="extraction.runCount" />
          <RunAgainHint />

          <template v-if="extraction.records.length">
            <ResultsToolbar />
            <ResultsTable />
          </template>
          <p v-else class="placeholder">No people found. Check the documents above, or select more fields and run again.</p>
        </template>
      </AppCard>
    </div>
  </main>

  <!-- Teleported into <body> by PrintView itself, so where it sits here doesn't matter. -->
  <PrintView v-if="printing && hasTable" />
</template>
