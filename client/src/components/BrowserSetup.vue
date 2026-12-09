<script setup>
// Pages built by JavaScript: why they weren't read, and the browser engine that
// can read them. Nothing is downloaded until you press "Set up": the size is shown
// first, and it's your choice.
//
// DocumentStatus shows this, and is made afresh for each run, so "Not now" lasts
// until the next run. The setup itself goes on in the meta store, so it carries
// on (and this panel catches up) whatever happens to the component.
import { computed, ref } from 'vue';
import { useExtractionStore } from '../stores/extraction.js';
import { useMetaStore } from '../stores/meta.js';
import { setupSize } from '../utils/documents.js';

const props = defineProps({
  /** How many documents need the browser. */
  count: { type: Number, required: true },
});

const extraction = useExtractionStore();
const meta = useMetaStore();
const dismissed = ref(false);

const size = computed(() => setupSize(meta.browser));
const thesePages = computed(() => (props.count === 1 ? 'this page' : 'these pages'));
const KNOWN_BROWSERS = ['Chrome', 'Edge', 'Chromium'];

/** "(it uses the Chrome on this computer)" */
const uses = computed(() => {
  const { engine, browserDownload } = meta.browser;
  if (browserDownload) return ' (no Chrome or Edge was found on this computer)';
  if (!engine) return '';
  return KNOWN_BROWSERS.includes(engine) ? ` (it uses the ${engine} on this computer)` : ` (it uses ${engine})`;
});

/** Read aloud by screen readers when the setup moves on. */
const spoken = computed(() => {
  const { state, step, message } = meta.browser;
  if (state === 'installing') return step;
  if (state === 'ready') return `The browser engine is ready. Run again to read ${thesePages.value}.`;
  if (state === 'failed') return message;
  return '';
});
</script>

<template>
  <p class="visually-hidden" aria-live="polite">{{ spoken }}</p>
  <div v-if="!dismissed" class="notice notice--info browser-setup">
    <!-- v-if / v-else-if / v-else: one of these at a time, by the engine's state. -->
    <template v-if="meta.browser.state === 'installing'">
      <p class="row">
        <span class="spinner spinner--small" aria-hidden="true" />
        <span>{{ meta.browser.step || 'Setting up the browser engine…' }}</span>
      </p>
      <p class="muted small">You can keep using DatFilter meanwhile.</p>
    </template>

    <div v-else-if="meta.browser.state === 'ready'" class="run-again">
      <div class="run-again__text">
        <p>The browser engine is ready{{ uses }}. Run again to read {{ thesePages }}.</p>
        <p v-if="!extraction.canRun" class="muted small">{{ extraction.blocker }}</p>
      </div>
      <button type="button" class="button" :disabled="!extraction.canRun" @click="extraction.run()">Run again</button>
    </div>

    <template v-else>
      <p>
        <strong>{{ count === 1 ? 'This page is' : `These ${count} pages are` }} built by JavaScript,</strong>
        so the site sends {{ count === 1 ? 'it' : 'them' }} without {{ count === 1 ? 'its' : 'their' }} text: a browser has to
        run {{ count === 1 ? 'the page' : 'each page' }} first.
      </p>
      <p v-if="size.text">
        DatFilter can do that with a browser engine. It’s an extra download of {{ size.text }}{{ uses }}, so it’s up to you.
      </p>
      <p class="muted small">
        It goes into the <code>browser-engine</code> folder inside DatFilter’s folder. To remove it, delete that folder.
      </p>
      <p v-if="meta.browser.state === 'failed'" class="text-error">{{ meta.browser.message }}</p>
      <div class="row row--wrap">
        <button type="button" class="button button--primary" @click="meta.setUpBrowser()">
          {{ meta.browser.state === 'failed' ? 'Try again' : size.short ? `Set up (${size.short})` : 'Set up' }}
        </button>
        <button type="button" class="button button--quiet" @click="dismissed = true">Not now</button>
      </div>
    </template>
  </div>
</template>
