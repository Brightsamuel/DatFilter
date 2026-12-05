<script setup>
// Above the table when the fields or options changed after the run that made it:
// "Gender was selected after this run, so its column is empty. [Run again]".
//
// Two root elements (a "fragment"). The live region is always on the page, so
// screen readers hear the hint when it appears; it's visually hidden and
// positioned, so it takes no room. The box you see comes and goes with v-if.
import { computed } from 'vue';
import { useExtractionStore } from '../stores/extraction.js';

const extraction = useExtractionStore();
const spoken = computed(() => (extraction.changes.length ? `${extraction.changes.join(' ')} Run again to update the table.` : ''));
</script>

<template>
  <p class="visually-hidden" aria-live="polite">{{ spoken }}</p>
  <div v-if="extraction.changes.length" class="notice notice--info run-again">
    <div class="run-again__text">
      <p v-for="sentence in extraction.changes" :key="sentence">{{ sentence }}</p>
      <p v-if="!extraction.canRun" class="muted small">{{ extraction.blocker }}</p>
    </div>
    <button type="button" class="button" :disabled="!extraction.canRun" @click="extraction.run()">Run again</button>
  </div>
</template>
