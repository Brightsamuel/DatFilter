// The inputs (files, pasted text, links), the options, and running an
// extraction: its status, the result, and cancelling it.

import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import { extract } from '../api.js';
import { usePersistentRef } from '../composables/usePersistentRef.js';
import { changesSinceRun } from '../utils/documents.js';
import { useFieldsStore } from './fields.js';
import { useMetaStore } from './meta.js';

const OPTION_VALUES = { mode: ['rules', 'ai'], recordMode: ['auto', 'single'], dateOrder: ['DMY', 'MDY'] };
// followLinks came later: options saved before it are still good, and get it switched off.
const isOptions = (v) =>
  Boolean(v) &&
  Object.entries(OPTION_VALUES).every(([key, allowed]) => allowed.includes(v[key])) &&
  (v.followLinks === undefined || typeof v.followLinks === 'boolean');

const sameFile = (a, b) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

export const useExtractionStore = defineStore('extraction', () => {
  const fields = useFieldsStore();
  const meta = useMetaStore();

  // ── Inputs. Not remembered between visits: files can't be, and pasted text may be private.
  // shallowRef: Vue only notices when the whole list is replaced (files.value = [...]),
  // not changes made inside it. A list of File objects needs nothing more, so every
  // change below builds a new list.
  const files = shallowRef([]);
  const text = ref('');
  const urls = ref([]);
  const notices = ref([]); // problems with inputs just added ("too large", "not a link")

  const options = usePersistentRef(
    'options',
    { mode: 'rules', recordMode: 'auto', dateOrder: 'DMY', followLinks: false },
    { validate: isOptions },
  );
  options.value.followLinks ??= false;

  // AI mode remembered from an earlier visit, but the server has no key now: fall back to rules.
  watch(
    () => meta.status === 'ready' && !meta.ai.available,
    (aiOff) => {
      if (aiOff && options.value.mode === 'ai') options.value.mode = 'rules';
    },
    { immediate: true },
  );

  // ── The run
  const status = ref('idle'); // idle | running | done | error
  const error = ref('');
  const result = shallowRef(null); // { documents, records, warnings, stats }: large and never edited
  // What the run behind `result` was asked for: { fields, customFields, options, links }
  // (links: how many). A copy, so later changes to the fields and options can be compared with it.
  const used = shallowRef(null);
  const runCount = ref(0); // goes up with each finished run, so a component can start afresh for it
  const runningMode = ref(''); // the method of the run going on now ('rules' or 'ai'), '' when none is
  let controller = null; // lets "Cancel" stop the request

  const inputCount = computed(() => files.value.length + urls.value.length + (text.value.trim() ? 1 : 0));
  /** Why "Extract" can't run right now, or '' when it can. */
  const blocker = computed(() => {
    if (status.value === 'running') return 'Working on it…';
    if (meta.status !== 'ready') return 'Waiting for the server…';
    if (!inputCount.value) return 'Add a file, some text or a link first.';
    if (!fields.selectedKeys.length) return 'Select at least one field.';
    if (options.value.mode === 'ai' && !meta.ai.available) return 'AI mode isn’t set up on the server.';
    return '';
  });
  const canRun = computed(() => blocker.value === '');
  const documents = computed(() => result.value?.documents ?? []);
  const records = computed(() => result.value?.records ?? []);
  const warnings = computed(() => result.value?.warnings ?? []);
  const stats = computed(() => result.value?.stats ?? null);

  /** Why the results may be out of date ("Gender was selected after this run…"), or [] when they aren't. */
  const changes = computed(() => {
    if (!used.value || !result.value) return [];
    return changesSinceRun(used.value, {
      fields: fields.selectedFields,
      customFields: fields.customSpecs,
      options: options.value,
    });
  });

  function addFiles(fileList) {
    const { maxFiles, maxFileMB } = meta.limits;
    const next = [...files.value];
    const problems = [];
    for (const file of fileList) {
      if (next.some((f) => sameFile(f, file))) continue; // already added
      if (file.size > maxFileMB * 1024 * 1024) problems.push(`${file.name} is larger than ${maxFileMB} MB, so it wasn’t added.`);
      else if (next.length >= maxFiles) problems.push(`At most ${maxFiles} files at a time, so ${file.name} wasn’t added.`);
      else next.push(file);
    }
    files.value = next;
    notices.value = problems;
  }

  function removeFile(index) {
    files.value = files.value.filter((_, i) => i !== index);
  }

  /** Add the links found in some text (one per line, or separated by spaces). Returns true if all were fine. */
  function addUrls(input) {
    const { maxUrls } = meta.limits;
    const problems = [];
    for (const raw of input.split(/[\s,]+/).filter(Boolean)) {
      let url = null;
      try {
        url = new URL(raw);
      } catch {
        // not a link
      }
      if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
        problems.push(`“${raw}” isn’t a web link: it should start with http:// or https://.`);
      } else if (urls.value.length >= maxUrls) {
        problems.push(`At most ${maxUrls} links at a time.`);
        break;
      } else if (!urls.value.includes(url.href)) {
        urls.value.push(url.href);
      }
    }
    notices.value = problems;
    return problems.length === 0;
  }

  function removeUrl(index) {
    urls.value.splice(index, 1);
  }

  function clearInputs() {
    files.value = [];
    text.value = '';
    urls.value = [];
    notices.value = [];
  }

  async function run() {
    if (!canRun.value) return;
    controller = new AbortController();
    status.value = 'running';
    error.value = '';
    // Copied now, as they are sent: you can change the fields while the run is going.
    // (A JSON round trip makes a plain, deep copy of plain data.)
    const asked = JSON.parse(
      JSON.stringify({ fields: fields.selectedKeys, customFields: fields.customSpecs, options: options.value }),
    );
    runningMode.value = asked.options.mode;
    const links = urls.value.length;
    try {
      result.value = await extract(
        { files: files.value, text: text.value, urls: urls.value, ...asked },
        { signal: controller.signal },
      );
      used.value = { ...asked, links };
      runCount.value += 1;
      status.value = 'done';
    } catch (e) {
      if (e.name === 'AbortError') {
        status.value = result.value ? 'done' : 'idle'; // cancelled: keep the previous results
      } else {
        error.value = e.message;
        status.value = 'error';
      }
    } finally {
      controller = null;
      runningMode.value = '';
    }
  }

  function cancel() {
    controller?.abort();
  }

  function clearResults() {
    result.value = null;
    used.value = null;
    status.value = 'idle';
    error.value = '';
  }

  return {
    files, text, urls, notices, options, status, error, result, used, runCount, runningMode,
    inputCount, blocker, canRun, documents, records, warnings, stats, changes,
    addFiles, removeFile, addUrls, removeUrl, clearInputs, run, cancel, clearResults,
  };
});
