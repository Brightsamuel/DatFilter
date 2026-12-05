<script setup>
// The "Export" panel: download the results as CSV, Excel or JSON, copy them,
// or print them. Every option takes what the table shows: your search and ★
// filter, your column order, and every page, not just the one on screen.
// Printing is App's job (it owns the print view), so Print… sends an event up.
import { computed, ref, useId } from 'vue';
import { useResultsStore } from '../stores/results.js';
import { MIME, downloadBlob, exportFileName, toCSV, toClipboard, toJSON, toXlsx } from '../utils/exporters.js';
import { plural } from '../utils/format.js';

const emit = defineEmits(['print']);

const results = useResultsStore();
const id = useId();

const status = ref(''); // what happened: shown, and read aloud by screen readers
const failed = ref(false);
const busy = ref(null); // the option still working: the Excel file takes a moment

const people = (count) => plural(count, 'person', 'people');
const summary = computed(() => `${people(results.rows.length)} · ${plural(results.columns.length, 'column')}`);

/** Why there's nothing to export, when there isn't anything. */
const nothing = computed(() => {
  if (!results.columns.length) return 'There are no columns: select some fields.';
  if (results.rows.length) return '';
  const query = results.query.trim();
  return query ? `No one matches “${query}”.` : 'Everyone found is missing a ★ field.';
});

async function download(format) {
  const { rows, columns } = results; // the rows and columns as they are right now
  const name = exportFileName(format);
  const blob =
    format === 'xlsx'
      ? await toXlsx(rows, columns)
      : new Blob([format === 'csv' ? toCSV(rows, columns) : toJSON(rows, columns)], { type: MIME[format] });
  downloadBlob(blob, name);
  return `Downloaded ${name}: ${people(rows.length)}.`;
}

async function copy() {
  await toClipboard(results.rows, results.columns);
  return `Copied ${plural(results.rows.length, 'row')} and the headings. Paste them anywhere.`;
}

const options = [
  { id: 'csv', label: 'Download CSV', hint: 'Opens in any spreadsheet or text editor.', run: () => download('csv') },
  {
    id: 'xlsx',
    label: 'Download Excel',
    hint: 'Keeps phone numbers as written, with their leading 0 or +.',
    working: 'Making the Excel file…',
    run: () => download('xlsx'),
  },
  { id: 'json', label: 'Download JSON', hint: 'For other programs: one object per person.', run: () => download('json') },
  { id: 'copy', label: 'Copy table', hint: 'Paste into a spreadsheet, a document or an email.', run: copy },
];

// An async click handler: Vue doesn't wait for it, so a busy flag stops a
// second click from starting the same work again while the first is running.
async function choose(option) {
  if (busy.value || nothing.value) return;
  busy.value = option.id;
  failed.value = false;
  status.value = option.working ?? '';
  try {
    status.value = await option.run();
  } catch (error) {
    failed.value = true;
    status.value =
      option.id === 'copy'
        ? 'The browser didn’t allow copying. Try a download instead.'
        : `Couldn’t make the file: ${error.message}`;
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div class="export-menu">
    <p class="export-menu__summary">
      <strong>{{ summary }}</strong>
      <span class="muted small">As the table shows them: your search, ★ filter and column order, from every page.</span>
    </p>

    <p v-if="nothing" class="notice notice--info small">Nothing to export. {{ nothing }}</p>

    <ul class="export-list">
      <li v-for="option in options" :key="option.id">
        <!-- aria-labelledby and aria-describedby: the button's name is just its label,
             and the hint is read after it as a description. -->
        <button
          type="button"
          class="export-list__button"
          :disabled="Boolean(nothing)"
          :aria-disabled="busy ? 'true' : undefined"
          :aria-labelledby="`${id}-${option.id}`"
          :aria-describedby="`${id}-${option.id}-hint`"
          @click="choose(option)"
        >
          <span :id="`${id}-${option.id}`" class="export-list__label">{{ option.label }}</span>
          <span :id="`${id}-${option.id}-hint`" class="export-list__hint">{{ option.hint }}</span>
        </button>
      </li>
      <li>
        <button
          type="button"
          class="export-list__button"
          :disabled="Boolean(nothing)"
          :aria-disabled="busy ? 'true' : undefined"
          :aria-labelledby="`${id}-print`"
          :aria-describedby="`${id}-print-hint`"
          @click="busy || emit('print')"
        >
          <span :id="`${id}-print`" class="export-list__label">Print…</span>
          <span :id="`${id}-print-hint`" class="export-list__hint">Choose “Save as PDF” in the print dialog for a PDF.</span>
        </button>
      </li>
    </ul>

    <p class="export-menu__status" :class="{ 'export-menu__status--error': failed }" aria-live="polite">
      <span v-if="busy" class="spinner spinner--small" aria-hidden="true" />
      {{ status }}
    </p>
  </div>
</template>
