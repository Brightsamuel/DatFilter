<script setup>
// One cell of the results table: the value, a dot when the extractor wasn't
// sure of it, and hover text saying how and where it was found.
import { computed } from 'vue';
import { hasValue } from '../utils/records.js';

// Vue 3.5: props can be destructured and still update when the parent passes
// new ones. "= null" is the default when the parent passes nothing.
const { cell = null } = defineProps({
  // { value, confidence: 'high' | 'medium' | 'low', method, snippet, alternatives? }
  // or nothing, when this field wasn't found for this person
  cell: Object,
});

/** How each method found a value, in plain words. */
const HOW = {
  label: 'found next to its label',
  column: 'found in a column with that heading',
  content: 'recognised from what the column contains',
  pattern: 'recognised by its pattern',
  nlp: 'recognised as a name',
  heuristic: 'guessed from the first line of a block',
  derived: 'worked out from other fields',
  ai: 'read by AI',
};
/** AI values are checked against the document's text: that check sets their confidence. */
const AI_CHECK = {
  high: 'read by AI, and found word for word in the document',
  medium: 'read by AI, but not found word for word in the document’s text',
};

const found = computed(() => hasValue(cell));
const confidence = computed(() => cell?.confidence ?? 'high');
const others = computed(() => (found.value ? (cell.alternatives ?? []) : []));

/** The hover text, one fact per line; undefined leaves out the title attribute. */
const details = computed(() => {
  if (!found.value) return undefined;
  const level = `${confidence.value[0].toUpperCase()}${confidence.value.slice(1)}`;
  const how = (cell.method === 'ai' && AI_CHECK[confidence.value]) || HOW[cell.method] || 'found by the extractor';
  const lines = [`${level} confidence: ${how}.`];
  if (cell.snippet) lines.push(`From: “${cell.snippet}”`);
  if (others.value.length) lines.push(`Also found: ${others.value.join(' · ')}`);
  return lines.join('\n');
});
</script>

<template>
  <td :title="details">
    <div v-if="found" class="table__value">
      {{ cell.value }}
      <span v-if="confidence !== 'high'" class="confidence" :class="`confidence--${confidence}`">
        <span class="visually-hidden">({{ confidence }} confidence)</span>
      </span>
      <span v-if="others.length" class="alternatives">
        +{{ others.length }}<span class="visually-hidden">: {{ others.length === 1 ? 'another value was' : 'other values were' }} found</span>
      </span>
    </div>
  </td>
</template>
