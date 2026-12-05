<script setup>
// What gets printed: a plain table of everything the results table shows,
// every page of it, with a line saying what was searched and left out.
// App.vue adds it only while printing. <Teleport> renders it straight into
// <body>, beside the app instead of deep inside it, so the print stylesheet
// can hide the whole app and keep just this.
import { computed } from 'vue';
import { useResultsStore } from '../stores/results.js';
import { plural } from '../utils/format.js';
import { cellText } from '../utils/records.js';

const results = useResultsStore();

const today = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const people = (count) => plural(count, 'person', 'people');

/** The search, the filters and the sort, so the paper says what it holds. */
const details = computed(() => {
  const lines = [`${today} · ${people(results.rows.length)}`];
  const query = results.query.trim();
  if (query) lines.push(`matching “${query}”`);
  if (results.incompleteCount) {
    lines.push(
      results.showIncomplete
        ? `including ${people(results.incompleteCount)} missing a ★ field`
        : `leaving out ${people(results.incompleteCount)} missing a ★ field`,
    );
  }
  if (results.mergedCount) lines.push(`${plural(results.mergedCount, 'duplicate')} merged`);
  const sorted = results.sort && results.columns.find((column) => column.key === results.sort.key);
  if (sorted) lines.push(`sorted by ${sorted.label}, ${results.sort.dir === 'asc' ? 'ascending' : 'descending'}`);
  return lines.join(' · ');
});
</script>

<template>
  <Teleport to="body">
    <div class="print-view">
      <h1 class="print-view__title">Bio data</h1>
      <p class="print-view__details">{{ details }}</p>
      <table class="print-table">
        <thead>
          <tr>
            <th v-for="column in results.columns" :key="column.key">
              {{ column.label }}<template v-if="column.required"> ★</template>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in results.rows" :key="row.id">
            <td v-for="column in results.columns" :key="column.key">{{ cellText(row, column) }}</td>
          </tr>
        </tbody>
      </table>
      <p class="print-view__footer">Made with DatFilter</p>
    </div>
  </Teleport>
</template>
