<script setup>
// The "Columns" panel: the table's columns in order, with buttons to move or
// remove each one. It does what dragging a heading does, from the keyboard or
// on a touch screen. The order lives in the fields store, so the table, the
// "Columns:" chips in Fields and the exports all follow it.
import { nextTick, ref, useTemplateRef } from 'vue';
import { useFieldsStore } from '../stores/fields.js';
import { useResultsStore } from '../stores/results.js';

const emit = defineEmits(['done']);

const fields = useFieldsStore();
const results = useResultsStore();

/** Read aloud by screen readers when it changes (the live region at the bottom). */
const announcement = ref('');

// ref="actions" inside v-for collects every button of the list in an array.
// Its order isn't guaranteed, so buttons are found by their data-key and data-action.
const actions = useTemplateRef('actions');
const foundInBox = useTemplateRef('foundInBox');

/**
 * Put focus back on a button after the list has changed. Vue moves list items
 * around the page to reorder them, and a moved button can lose focus. When the
 * button is now disabled (the column reached an end), its neighbour gets focus.
 */
async function refocus(key, action, fallback) {
  await nextTick(); // wait until Vue has updated the page
  const find = (name) => actions.value?.find((b) => b.dataset.key === key && b.dataset.action === name);
  const target = [find(action), find(fallback)].find((b) => b && !b.disabled);
  target?.focus();
}

function move(field, index, step) {
  const to = index + step;
  fields.moveField(field.key, to);
  announcement.value = `${field.label} moved to column ${to + 1} of ${fields.selectedFields.length}.`;
  refocus(field.key, step < 0 ? 'earlier' : 'later', step < 0 ? 'later' : 'earlier');
}

/** Untick the field. Its column goes; ticking it in Fields brings it back (as the last column). */
async function remove(field, index) {
  fields.toggle(field.key);
  announcement.value = `${field.label} column removed. Tick it in Fields to bring it back.`;
  const next = fields.selectedFields[Math.min(index, fields.selectedFields.length - 1)];
  if (next) refocus(next.key, 'remove');
  else {
    await nextTick();
    foundInBox.value?.focus();
  }
}

function resetOrder() {
  if (fields.inListOrder) return; // aria-disabled: the button stays focusable, so it does nothing instead
  fields.resetOrder();
  announcement.value = 'Columns are back in the order the fields are listed in.';
}
</script>

<template>
  <div class="column-manager">
    <p class="help">Drag a heading in the table by its ⋮⋮, or use the arrows here.</p>

    <!-- TransitionGroup renders an <ol> and slides the items to their new places. -->
    <TransitionGroup v-if="fields.selectedFields.length" tag="ol" name="reorder" class="column-list" aria-label="Column order">
      <li v-for="(field, index) in fields.selectedFields" :key="field.key" class="column-list__item">
        <span class="column-list__number" aria-hidden="true">{{ index + 1 }}</span>
        <span class="column-list__label">
          {{ field.label }}
          <template v-if="fields.isRequired(field.key)">
            <span class="table__star" aria-hidden="true">★</span><span class="visually-hidden">(required)</span>
          </template>
        </span>
        <button
          ref="actions"
          type="button"
          class="button button--icon"
          data-action="earlier"
          :data-key="field.key"
          :aria-label="`Move ${field.label} earlier`"
          title="Move earlier"
          :disabled="index === 0"
          @click="move(field, index, -1)"
        >
          ↑
        </button>
        <button
          ref="actions"
          type="button"
          class="button button--icon"
          data-action="later"
          :data-key="field.key"
          :aria-label="`Move ${field.label} later`"
          title="Move later"
          :disabled="index === fields.selectedFields.length - 1"
          @click="move(field, index, 1)"
        >
          ↓
        </button>
        <button
          ref="actions"
          type="button"
          class="button button--icon"
          data-action="remove"
          :data-key="field.key"
          :aria-label="`Remove the ${field.label} column`"
          title="Remove column"
          @click="remove(field, index)"
        >
          ✕
        </button>
      </li>
    </TransitionGroup>
    <p v-else class="muted small">No fields selected. Tick some in Fields.</p>

    <label class="toggle">
      <input ref="foundInBox" v-model="results.view.showFoundIn" type="checkbox" class="checkbox" />
      Show where each person was found
    </label>

    <div class="row row--between">
      <button type="button" class="button button--quiet" :aria-disabled="fields.inListOrder" @click="resetOrder">
        Reset order
      </button>
      <button type="button" class="button" @click="emit('done')">Done</button>
    </div>

    <p class="visually-hidden" aria-live="polite">{{ announcement }}</p>
  </div>
</template>
