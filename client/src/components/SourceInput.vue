<script setup>
// Where the data comes from: files (any type), pasted text, or links.
import { computed, nextTick, ref, useId, useTemplateRef } from 'vue';
import { useExtractionStore } from '../stores/extraction.js';
import { useMetaStore } from '../stores/meta.js';
import { formatBytes } from '../utils/format.js';

const extraction = useExtractionStore();
const meta = useMetaStore();
const id = useId();

// ── Tabs
const tabs = computed(() => [
  { id: 'files', label: 'Files', count: extraction.files.length },
  { id: 'text', label: 'Paste text', count: extraction.text.trim() ? 1 : 0 },
  { id: 'links', label: 'Links', count: extraction.urls.length },
]);
const activeTab = ref('files');
// ref="tabButtons" inside v-for collects all three <button>s in an array
// (in no guaranteed order, so we look them up by id).
const tabButtons = useTemplateRef('tabButtons');

/** Arrow keys move between tabs, as screen-reader users expect. */
async function onTabKeydown(event, index) {
  const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.value.length - 1 };
  if (!(event.key in moves)) return;
  event.preventDefault();
  const next = tabs.value[(moves[event.key] + tabs.value.length) % tabs.value.length];
  activeTab.value = next.id;
  await nextTick(); // wait until Vue has updated the page
  tabButtons.value.find((button) => button.id === `${id}-tab-${next.id}`)?.focus();
}

// ── Files
const fileInput = useTemplateRef('fileInput');
const dragging = ref(false);
const supported = computed(() => meta.sources.map((s) => s.label).join(', '));

/** Only files light up the drop zone: not a table column or text dragged across it. */
const isFileDrag = (event) => event.dataTransfer.types.includes('Files');

function onDragEnter(event) {
  if (isFileDrag(event)) dragging.value = true;
}

function onDragLeave(event) {
  // dragleave also fires when moving over a child element: only react when really leaving
  if (!event.currentTarget.contains(event.relatedTarget)) dragging.value = false;
}

function onDrop(event) {
  dragging.value = false;
  if (isFileDrag(event)) extraction.addFiles(event.dataTransfer.files);
}

function onPick(event) {
  extraction.addFiles(event.target.files);
  event.target.value = ''; // so picking the same file again still fires "change"
}

// ── Links
const linkDraft = ref('');

function addLinks() {
  if (extraction.addUrls(linkDraft.value)) linkDraft.value = '';
}
</script>

<template>
  <div class="source-input">
    <div class="tabs" role="tablist" aria-label="Kind of input">
      <button
        v-for="(tab, index) in tabs"
        :id="`${id}-tab-${tab.id}`"
        :key="tab.id"
        ref="tabButtons"
        type="button"
        role="tab"
        class="tabs__tab"
        :aria-selected="activeTab === tab.id"
        :aria-controls="`${id}-panel-${tab.id}`"
        :tabindex="activeTab === tab.id ? 0 : -1"
        @click="activeTab = tab.id"
        @keydown="onTabKeydown($event, index)"
      >
        {{ tab.label }}
        <span v-if="tab.count" class="badge">{{ tab.count }}</span>
      </button>
    </div>

    <!-- Files -->
    <div
      v-show="activeTab === 'files'"
      :id="`${id}-panel-files`"
      role="tabpanel"
      :aria-labelledby="`${id}-tab-files`"
      class="tabs__panel"
    >
      <div
        class="dropzone"
        :class="{ 'dropzone--active': dragging }"
        @dragenter.prevent="onDragEnter"
        @dragover.prevent
        @dragleave="onDragLeave"
        @drop.prevent="onDrop"
      >
        <p class="dropzone__title">Drop files here</p>
        <p class="muted">or</p>
        <button type="button" class="button" @click="fileInput.click()">Choose files…</button>
        <input ref="fileInput" type="file" multiple class="visually-hidden" tabindex="-1" @change="onPick" />
        <p class="muted small">
          Any file type. Best read: {{ supported || 'loading…' }}. Up to {{ meta.limits.maxFiles }} files,
          {{ meta.limits.maxFileMB }} MB each.
        </p>
      </div>

      <ul v-if="extraction.files.length" class="item-list" aria-label="Files to read">
        <li v-for="(file, index) in extraction.files" :key="`${file.name}-${file.size}-${file.lastModified}`" class="item-list__item">
          <span class="item-list__name" :title="file.name">{{ file.name }}</span>
          <span class="muted small">{{ formatBytes(file.size) }}</span>
          <button type="button" class="button button--icon" :aria-label="`Remove ${file.name}`" @click="extraction.removeFile(index)">
            ✕
          </button>
        </li>
      </ul>
    </div>

    <!-- Pasted text -->
    <div
      v-show="activeTab === 'text'"
      :id="`${id}-panel-text`"
      role="tabpanel"
      :aria-labelledby="`${id}-tab-text`"
      class="tabs__panel"
    >
      <label :for="`${id}-text`" class="label">Text to read</label>
      <textarea
        :id="`${id}-text`"
        v-model="extraction.text"
        class="textarea"
        rows="9"
        :maxlength="meta.limits.maxPasteChars"
        placeholder="Paste anything: a form, an email, a CV, spreadsheet cells, JSON…"
        spellcheck="false"
      />
      <div class="row row--between">
        <span class="muted small">{{ extraction.text.length.toLocaleString() }} characters</span>
        <button v-if="extraction.text" type="button" class="button button--quiet" @click="extraction.text = ''">Clear</button>
      </div>
    </div>

    <!-- Links -->
    <div
      v-show="activeTab === 'links'"
      :id="`${id}-panel-links`"
      role="tabpanel"
      :aria-labelledby="`${id}-tab-links`"
      class="tabs__panel"
    >
      <form class="stack" @submit.prevent="addLinks">
        <label :for="`${id}-links`" class="label">Web pages or files to download</label>
        <textarea
          :id="`${id}-links`"
          v-model="linkDraft"
          class="textarea"
          rows="3"
          placeholder="https://example.com/team&#10;https://example.com/staff.csv"
          spellcheck="false"
          @keydown.enter.ctrl.prevent="addLinks"
        />
        <div class="row row--between">
          <span class="muted small">One per line. Up to {{ meta.limits.maxUrls }} links.</span>
          <button type="submit" class="button" :disabled="!linkDraft.trim()">Add links</button>
        </div>
      </form>

      <ul v-if="extraction.urls.length" class="item-list" aria-label="Links to read">
        <li v-for="(url, index) in extraction.urls" :key="url" class="item-list__item">
          <span class="item-list__name" :title="url">{{ url }}</span>
          <button type="button" class="button button--icon" :aria-label="`Remove ${url}`" @click="extraction.removeUrl(index)">
            ✕
          </button>
        </li>
      </ul>

      <div class="form-row source-input__follow">
        <label class="toggle">
          <input
            v-model="extraction.options.followLinks"
            type="checkbox"
            class="checkbox"
            :aria-describedby="`${id}-follow-help`"
          />
          Also read the pages they link to (same site only)
        </label>
        <p :id="`${id}-follow-help`" class="help">
          Up to {{ meta.limits.maxLinkedPages }} pages per link, one at a time, skipping pages the site asks robots
          not to read.
          <template v-if="extraction.options.mode === 'ai'">Every page read is sent to Claude and charged.</template>
        </p>
      </div>
    </div>

    <!-- A live region is read aloud when its content changes. It must already be on
         the page before that, so only the list inside it comes and goes. -->
    <div class="source-input__notices" aria-live="polite">
      <ul v-if="extraction.notices.length" class="notice notice--warning">
        <li v-for="notice in extraction.notices" :key="notice">{{ notice }}</li>
      </ul>
    </div>
  </div>
</template>
