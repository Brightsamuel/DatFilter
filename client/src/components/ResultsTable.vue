<script setup>
// The table of people. The results store has already merged, filtered, searched,
// sorted and paged the rows: this component draws them, turns clicks on the
// column headings into sorting, and lets you drag a heading to move its column.
import { computed, ref, useTemplateRef, watch } from 'vue';
import { useFieldsStore } from '../stores/fields.js';
import { PAGE_SIZES, useResultsStore } from '../stores/results.js';
import { FOUND_IN, dropIndex, placeText } from '../utils/records.js';
import TablePager from './TablePager.vue';
import ValueCell from './ValueCell.vue';

const results = useResultsStore();
const fields = useFieldsStore();

const DIRECTION = { asc: 'ascending', desc: 'descending' };
const ICON = { asc: '▲', desc: '▼' };
/** 'asc' or 'desc' when the table is sorted by this column, otherwise undefined. */
const sortedBy = (column) => (results.sort?.key === column.key ? results.sort.dir : undefined);

/** Read by screen readers before the table: what it holds and how it's sorted. */
const caption = computed(() => {
  const column = results.sort && results.columns.find((c) => c.key === results.sort.key);
  return column
    ? `People found, sorted by ${column.label}, ${DIRECTION[results.sort.dir]}.`
    : 'People found. Choose a column heading to sort by it.';
});

/** For a merged person, every place they were found, one per line. */
const allPlaces = (row) => (row.sources.length > 1 ? row.sources.map(placeText).join('\n') : undefined);

// A new page, sort or search starts at the top of the table. The watch follows
// the rows' ids, so moving a column (same rows, same order) keeps your place.
// flush: 'post' runs this after Vue has updated the page.
const scroller = useTemplateRef('scroller');
watch(
  () => results.pageRows.map((row) => row.id).join('\n'),
  () => scroller.value?.scrollTo({ top: 0 }),
  { flush: 'post' },
);

// ── Moving a column by dragging its heading
// The drag carries the column's key under a type of our own. While dragging,
// the page may only look at the types, not the data, so the type is what tells
// a column apart from a file or some text dragged onto the table.
const COLUMN_DRAG = 'application/x-datfilter-column';
const isColumnDrag = (event) => event.dataTransfer.types.includes(COLUMN_DRAG);

const dragging = ref(null); // the key of the column being dragged
const dropAt = ref(null); // where it would land: { key, side: 'before' | 'after' }

/** Which half of the heading the pointer is over. "Found in" stays last, so always before it. */
function sideOf(event, column) {
  if (column.key === FOUND_IN.key) return 'before';
  const box = event.currentTarget.getBoundingClientRect();
  return event.clientX < box.left + box.width / 2 ? 'before' : 'after';
}

function onDragStart(event, column) {
  event.dataTransfer.setData(COLUMN_DRAG, column.key);
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setDragImage(event.target.closest('th'), 12, 12); // the whole heading follows the pointer
  dragging.value = column.key;
}

// No .prevent modifier here: preventing the default is what accepts a drop, and
// only column drags may be accepted. Anything else is left alone.
function onDragOver(event, column) {
  if (!isColumnDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  dropAt.value = { key: column.key, side: sideOf(event, column) };
}

function onDragLeave(event, column) {
  // dragleave also fires when moving onto the sort button inside the heading.
  if (event.currentTarget.contains(event.relatedTarget)) return;
  if (dropAt.value?.key === column.key) dropAt.value = null;
}

function onDrop(event, column) {
  if (!isColumnDrag(event)) return;
  event.preventDefault();
  const key = event.dataTransfer.getData(COLUMN_DRAG);
  fields.moveField(key, dropIndex(fields.selectedKeys, key, column.key, sideOf(event, column)));
  endDrag();
}

/** The drag is over: dropped, or cancelled with Esc or by letting go elsewhere. */
function endDrag() {
  dragging.value = null;
  dropAt.value = null;
}

/** The line showing where the column would land, unless it wouldn't move at all. */
const dropLine = computed(() => {
  const at = dropAt.value;
  const key = dragging.value;
  if (!at || !key) return at;
  const stays = dropIndex(fields.selectedKeys, key, at.key, at.side) === fields.selectedKeys.indexOf(key);
  return stays ? null : at;
});

function headingClass(column) {
  const line = dropLine.value?.key === column.key ? dropLine.value.side : null;
  return {
    'table__th--dragging': dragging.value === column.key,
    'table__th--drop-before': line === 'before',
    'table__th--drop-after': line === 'after',
  };
}
</script>

<template>
  <!-- A component can have several root elements: these become children of the card body. -->
  <p v-if="!results.columns.length" class="placeholder">
    No columns to show. Select some fields, or show where each person was found.
  </p>

  <div v-else-if="!results.rows.length" class="placeholder">
    <template v-if="results.query">
      <p>No one matches “{{ results.query }}”.</p>
      <button type="button" class="button" @click="results.clearSearch()">Clear the search</button>
    </template>
    <template v-else>
      <p>Everyone found is missing a ★ field.</p>
      <button type="button" class="button" @click="results.showIncomplete = true">Show them anyway</button>
    </template>
  </div>

  <template v-else>
    <!-- The table scrolls inside this box, so its heading row can stay in view.
         tabindex="0" lets keyboard users focus it and scroll with the arrow keys. -->
    <div
      ref="scroller"
      class="table-wrap"
      :class="{ 'table-wrap--tall': results.pageRows.length > 4 }"
      tabindex="0"
      role="region"
      aria-label="Results table"
    >
      <table class="table">
        <caption class="visually-hidden">{{ caption }}</caption>
        <thead>
          <tr>
            <th
              v-for="column in results.columns"
              :key="column.key"
              scope="col"
              :aria-sort="DIRECTION[sortedBy(column)]"
              :class="headingClass(column)"
              @dragenter="onDragOver($event, column)"
              @dragover="onDragOver($event, column)"
              @dragleave="onDragLeave($event, column)"
              @drop="onDrop($event, column)"
            >
              <!-- The grip is for the mouse; the Columns panel does the same from the keyboard. -->
              <span
                v-if="column.key !== FOUND_IN.key"
                class="table__grip"
                draggable="true"
                title="Drag to move this column"
                aria-hidden="true"
                @dragstart="onDragStart($event, column)"
                @dragend="endDrag"
              >⋮⋮</span>
              <button type="button" class="table__sort" :class="{ 'table__sort--grip': column.key !== FOUND_IN.key }" @click="results.toggleSort(column.key)">
                {{ column.label }}
                <template v-if="column.required">
                  <span class="table__star" aria-hidden="true">★</span>
                  <span class="visually-hidden">(required)</span>
                </template>
                <span class="table__sort-icon" :class="{ 'table__sort-icon--on': sortedBy(column) }" aria-hidden="true">
                  {{ ICON[sortedBy(column)] ?? '↕' }}
                </span>
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in results.pageRows" :key="row.id" :class="{ 'table__row--incomplete': results.incomplete.has(row) }">
            <!-- One cell per column. <template> groups without adding an element. -->
            <template v-for="column in results.columns" :key="column.key">
              <td v-if="column.key === FOUND_IN.key" class="table__found-in" :title="allPlaces(row)">
                <div class="table__value">
                  {{ placeText(row.sources[0]) }}
                  <span v-if="row.sources.length > 1" class="badge">
                    +{{ row.sources.length - 1 }}<span class="visually-hidden">, also in {{ row.sources.slice(1).map(placeText).join('; ') }}</span>
                  </span>
                </div>
              </td>
              <ValueCell v-else :cell="row.values[column.key]" />
            </template>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="results-footer">
      <p class="legend">
        <span class="legend__item"><span class="confidence confidence--medium" aria-hidden="true" /> medium confidence</span>
        <span class="legend__item"><span class="confidence confidence--low" aria-hidden="true" /> low confidence</span>
        <span>Hover over a value to see how it was found.</span>
      </p>
      <TablePager v-model:page="results.page" v-model:page-size="results.view.pageSize" :total="results.rows.length" :sizes="PAGE_SIZES" />
    </div>
  </template>
</template>
