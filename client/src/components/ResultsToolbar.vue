<script setup>
// Above the table: the search box, the merge switch, and a line saying what's shown.
import { computed, useId } from 'vue';
import { useResultsStore } from '../stores/results.js';
import { plural } from '../utils/format.js';

const results = useResultsStore();
const id = useId();

/** "Showing 1–50 of 120 people", or just "12 people" when they all fit on the page. */
const shown = computed(() => {
  const total = results.rows.length;
  const people = plural(total, 'person', 'people');
  const first = results.pageStart + 1;
  const last = results.pageStart + results.pageRows.length;
  const range = total > results.pageRows.length ? `Showing ${first.toLocaleString()}–${last.toLocaleString()} of ${people}` : people;
  const query = results.query.trim();
  return query ? `${range} matching “${query}”` : range;
});

const mergeHelp = computed(() =>
  results.canMerge
    ? 'People with the same email or phone number become one row, unless their names clash.'
    : 'Needs emails or phone numbers to compare, and none were found.',
);
</script>

<template>
  <div class="results-toolbar">
    <div class="results-toolbar__controls">
      <div class="results-toolbar__search">
        <label :for="`${id}-search`" class="visually-hidden">Search the results</label>
        <input
          :id="`${id}-search`"
          v-model="results.query"
          type="search"
          class="input"
          placeholder="Search names, emails, places…"
          autocomplete="off"
          spellcheck="false"
          @keydown.esc="results.clearSearch()"
        />
      </div>
      <label class="toggle" :title="mergeHelp">
        <input
          v-model="results.view.merge"
          type="checkbox"
          class="checkbox"
          :disabled="!results.canMerge"
          :aria-describedby="`${id}-merge-help`"
        />
        Merge duplicates
      </label>
      <span :id="`${id}-merge-help`" class="visually-hidden">{{ mergeHelp }}</span>
    </div>

    <p class="results-counts" aria-live="polite">
      <span>{{ shown }}</span>
      <span v-if="results.mergedCount"> · {{ plural(results.mergedCount, 'duplicate') }} merged</span>
      <span v-if="results.incompleteCount && !results.showIncomplete">
        · {{ results.incompleteCount.toLocaleString() }} hidden: missing a ★ field
        <button type="button" class="link-button" @click="results.showIncomplete = true">Show them</button>
      </span>
      <span v-else-if="results.incompleteCount">
        · {{ results.incompleteCount.toLocaleString() }} missing a ★ field, shown faded
        <button type="button" class="link-button" @click="results.showIncomplete = false">Hide them</button>
      </span>
    </p>
  </div>
</template>
