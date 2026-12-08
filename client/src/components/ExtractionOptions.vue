<script setup>
// How to extract. Each option is its own v-model, so the parent writes:
//   <ExtractionOptions v-model:mode="..." v-model:record-mode="..." v-model:date-order="..." :ai="..." />
import { useId } from 'vue';

const mode = defineModel('mode', { type: String, required: true });
const recordMode = defineModel('recordMode', { type: String, required: true });
const dateOrder = defineModel('dateOrder', { type: String, required: true });

defineProps({
  /** From the server: { available, model } */
  ai: { type: Object, required: true },
});

const id = useId();
</script>

<template>
  <div class="options">
    <fieldset class="option-group">
      <legend class="option-group__legend">Method</legend>
      <label class="radio">
        <input v-model="mode" type="radio" value="rules" :name="`${id}-mode`" />
        <span><strong>Rules</strong>: free, works offline, shows where each value came from</span>
      </label>
      <label class="radio" :class="{ 'radio--disabled': !ai.available }">
        <input v-model="mode" type="radio" value="ai" :name="`${id}-mode`" :disabled="!ai.available" />
        <span><strong>AI (Claude)</strong>: also reads messy text, photos and scans</span>
      </label>
      <p v-if="!ai.available" class="help">
        AI mode is off. To turn it on, put an <code>ANTHROPIC_API_KEY</code> in <code>server/.env</code> and restart the server.
      </p>
      <div v-else-if="mode === 'ai'" class="notice notice--info">
        <p>
          Text, photos and scans are sent to Anthropic’s API ({{ ai.model }}) to be read, and each run is charged to your
          Anthropic account. Only use AI mode for data you’re allowed to share that way.
        </p>
        <p>Tables (spreadsheets, CSV, lists) are still read by their columns: that’s free and just as accurate.</p>
      </div>
    </fieldset>

    <fieldset class="option-group">
      <legend class="option-group__legend">People per document</legend>
      <label class="radio">
        <input v-model="recordMode" type="radio" value="auto" :name="`${id}-records`" />
        <span><strong>Find everyone</strong>: a list or a page can hold many people</span>
      </label>
      <label class="radio">
        <input v-model="recordMode" type="radio" value="single" :name="`${id}-records`" />
        <span><strong>One person per document</strong>: each file is about one person (forms, CVs)</span>
      </label>
      <p class="help">Tables always give one person per row.</p>
    </fieldset>

    <fieldset class="option-group">
      <legend class="option-group__legend">Dates written like 03/04/1990</legend>
      <label class="radio">
        <input v-model="dateOrder" type="radio" value="DMY" :name="`${id}-dates`" />
        <span><strong>Day first</strong>: 3 April 1990</span>
      </label>
      <label class="radio">
        <input v-model="dateOrder" type="radio" value="MDY" :name="`${id}-dates`" />
        <span><strong>Month first</strong>: March 4, 1990</span>
      </label>
    </fieldset>
  </div>
</template>
