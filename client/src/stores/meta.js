// What the server tells us about itself (GET /api/meta), loaded once at start-up.

import { defineStore } from 'pinia';
import { ref } from 'vue';
import { getMeta } from '../api.js';
import { useFieldsStore } from './fields.js';

export const useMetaStore = defineStore('meta', () => {
  const status = ref('loading'); // loading | ready | error
  const error = ref('');
  const sources = ref([]); // [{ id, label, extensions }]
  const ai = ref({ available: false, model: '' });
  const limits = ref({ maxFiles: 20, maxFileMB: 20, maxUrls: 10, maxPasteChars: 2_000_000, maxCustomFields: 30, maxPatternLength: 200 });

  async function load() {
    status.value = 'loading';
    error.value = '';
    try {
      const meta = await getMeta();
      sources.value = meta.sources;
      ai.value = meta.ai;
      limits.value = meta.limits;
      useFieldsStore().load(meta); // one store can use another
      status.value = 'ready';
    } catch (e) {
      error.value = e.message;
      status.value = 'error';
    }
  }

  return { status, error, sources, ai, limits, load };
});
