<script setup>
// One document in the list of what was read: a badge, how it was read, how many
// people were found, its note and message, and a preview. The slot holds what
// goes under it: the pages read by following its links.
import { computed } from 'vue';
import { documentStatus, foundNoOne, readAs, webLink } from '../utils/documents.js';
import { plural } from '../utils/format.js';

const props = defineProps({
  doc: { type: Object, required: true },
  followed: { type: Boolean, default: false }, // its links were followed (the pages are in the slot)
});

const item = computed(() => {
  const { doc } = props;
  const how = readAs(doc);
  const people = doc.recordCount > 0 && plural(doc.recordCount, 'person', 'people');
  const status = documentStatus(doc);
  return {
    status,
    link: webLink(doc),
    details: [how && `read as ${how}`, people].filter(Boolean).join(' · '), // "read as a table · 6 people"
    // Errors and unreadable files say so in colour; "needs AI" is advice, so it stays plain.
    messageClass: status.tone === 'error' || status.tone === 'warning' ? `text-${status.tone}` : null,
    // Read, but no one in it: what was read may show why. Not for a page whose links were
    // followed, nor for those pages: finding no one in a menu or an "About" page is expected.
    previewOpen: foundNoOne(doc) && !props.followed && !doc.linkedFrom,
  };
});
</script>

<template>
  <li class="document">
    <span :class="`doc-badge doc-badge--${item.status.tone}`">{{ item.status.label }}</span>
    <div class="document__body">
      <p class="document__title">
        <a v-if="item.link" :href="item.link" target="_blank" rel="noopener noreferrer" class="document__name">
          {{ doc.name }}<span class="visually-hidden"> (opens in a new tab)</span>
        </a>
        <span v-else class="document__name">{{ doc.name }}</span>
        <span v-if="item.details" class="muted"> · {{ item.details }}</span>
      </p>
      <p v-if="doc.message" class="document__message" :class="item.messageClass">{{ doc.message }}</p>
      <p v-if="doc.note" class="document__note">{{ doc.note }}</p>
      <details v-if="doc.preview" class="document__preview" :open="item.previewOpen">
        <summary>Preview</summary>
        <pre>{{ doc.preview }}</pre>
      </details>
      <slot />
    </div>
  </li>
</template>
