// What the results table shows: the columns in your order, and the rows after
// merging duplicates, the ★ filter, the search and the sort, a page at a time.
// The table, the toolbar and the pager all read from here (and later the export
// menu and the print view will too), so they always agree.

import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { usePersistentRef } from '../composables/usePersistentRef.js';
import { FOUND_IN, hasValue, mergeDuplicates, searchIndex, searchRows, sortRows, splitByRequired, toRows } from '../utils/records.js';
import { useExtractionStore } from './extraction.js';
import { useFieldsStore } from './fields.js';

export const PAGE_SIZES = [25, 50, 100, 250];

const isView = (v) =>
  Boolean(v) && typeof v.merge === 'boolean' && typeof v.showFoundIn === 'boolean' && PAGE_SIZES.includes(v.pageSize);

export const useResultsStore = defineStore('results', () => {
  // A store can use other stores: Pinia makes each one once and hands out the same one.
  const extraction = useExtractionStore();
  const fields = useFieldsStore();

  // ── How you like to see results, remembered between visits
  const view = usePersistentRef('results.view', { merge: true, showFoundIn: true, pageSize: 50 }, { validate: isView });

  // ── This visit only
  const query = ref('');
  const sort = ref(null); // null, or { key, dir: 'asc' | 'desc' }
  const page = ref(1);
  const showIncomplete = ref(false); // show the people missing a ★ field anyway

  /** The selected fields in your order, then "Found in". */
  const columns = computed(() => [
    ...fields.selectedFields.map((field) => ({
      key: field.key,
      label: field.label,
      type: field.type,
      required: fields.isRequired(field.key),
    })),
    ...(view.value.showFoundIn ? [FOUND_IN] : []),
  ]);

  // ── The pipeline. Each computed starts from the one before it. A computed keeps
  // its result and runs again only when something it read has changed: typing in
  // the search box re-runs the search and the sort, but not the merging.
  const allRows = computed(() => toRows(extraction.records));
  const merging = computed(() => (view.value.merge ? mergeDuplicates(allRows.value) : { rows: allRows.value, merged: 0 }));
  const split = computed(() => splitByRequired(merging.value.rows, fields.required));
  // Each row's searchable text. Rebuilt when the rows or columns change, not while you type.
  const index = computed(() => searchIndex(merging.value.rows, columns.value));
  const searched = computed(() =>
    searchRows(showIncomplete.value ? merging.value.rows : split.value.complete, query.value, index.value),
  );
  /** Every row to show, in order, on all pages. */
  const rows = computed(() => sortRows(searched.value, sort.value, columns.value));

  // ── Pages
  const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / view.value.pageSize)));
  const pageStart = computed(() => (page.value - 1) * view.value.pageSize);
  const pageRows = computed(() => rows.value.slice(pageStart.value, pageStart.value + view.value.pageSize));

  // ── Counts and flags for the toolbar and the table
  const mergedCount = computed(() => merging.value.merged);
  const incomplete = computed(() => new Set(split.value.incomplete)); // a Set: quick to ask "is this row missing a ★ field?"
  const incompleteCount = computed(() => split.value.incomplete.length);
  /** Merging needs emails or phone numbers to compare. */
  const canMerge = computed(() => allRows.value.some((row) => hasValue(row.values.email) || hasValue(row.values.phone)));

  // Back to the first page whenever what's shown changes. A watch can follow
  // several sources at once: refs, and getters for values inside other objects.
  watch([query, sort, showIncomplete, () => view.value.merge, () => view.value.pageSize, () => fields.required, () => extraction.result], () => {
    page.value = 1;
  });
  // Never past the last page (rows can disappear when columns change during a search).
  watch(pageCount, (count) => {
    if (page.value > count) page.value = count;
  });

  /** A click on a column heading: A to Z, then Z to A, then back to the order found. */
  function toggleSort(key) {
    if (sort.value?.key !== key) sort.value = { key, dir: 'asc' };
    else if (sort.value.dir === 'asc') sort.value = { key, dir: 'desc' };
    else sort.value = null;
  }

  function clearSearch() {
    query.value = '';
  }

  return {
    view, query, sort, page, showIncomplete,
    columns, rows, pageCount, pageStart, pageRows, mergedCount, incomplete, incompleteCount, canMerge,
    toggleSort, clearSearch,
  };
});
