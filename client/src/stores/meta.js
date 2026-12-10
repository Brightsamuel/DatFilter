// What the server tells us about itself (GET /api/meta), loaded once at start-up,
// and the browser engine, which can change while the app is open (it's set up from here).

import { defineStore } from 'pinia';
import { ref } from 'vue';
import { getBrowserStatus, getMeta, setUpBrowser as askToSetUpBrowser } from '../api.js';
import { useFieldsStore } from './fields.js';

const NO_BROWSER = { state: 'missing', engine: null, downloadMB: 0, browserDownload: false, step: '', message: '' };

export const useMetaStore = defineStore('meta', () => {
  const status = ref('loading'); // loading | ready | error
  const error = ref('');
  const sources = ref([]); // [{ id, label, extensions }]
  const ai = ref({ available: false, model: '' });
  const limits = ref({
    maxFiles: 20, maxFileMB: 20, maxUrls: 10, maxLinkedPages: 30, maxPasteChars: 2_000_000, maxCustomFields: 30, maxPatternLength: 200,
  });
  // { state: missing | installing | ready | failed, engine, downloadMB, browserDownload, step, message }
  const browser = ref(NO_BROWSER);

  async function load() {
    status.value = 'loading';
    error.value = '';
    try {
      const meta = await getMeta();
      sources.value = meta.sources;
      ai.value = meta.ai;
      limits.value = meta.limits;
      browser.value = meta.browser ?? NO_BROWSER;
      useFieldsStore().load(meta); // one store can use another
      status.value = 'ready';
      followSetup(); // the page was reloaded while it was being set up
    } catch (e) {
      error.value = e.message;
      status.value = 'error';
    }
  }

  // ── The browser engine
  let timer = null;

  /** While the server sets up the browser engine, ask how it's going every second. */
  function followSetup() {
    clearTimeout(timer);
    if (browser.value.state !== 'installing') return;
    timer = setTimeout(async () => {
      try {
        browser.value = await getBrowserStatus();
      } catch (e) {
        browser.value = { ...browser.value, state: 'failed', step: '', message: e.message };
      }
      followSetup();
    }, 1000);
  }

  /** The "Set up" button: the server downloads the browser engine. */
  async function setUpBrowser() {
    try {
      browser.value = await askToSetUpBrowser();
    } catch (e) {
      browser.value = { ...browser.value, state: 'failed', message: e.message };
    }
    followSetup();
  }

  return { status, error, sources, ai, limits, browser, load, setUpBrowser };
});
