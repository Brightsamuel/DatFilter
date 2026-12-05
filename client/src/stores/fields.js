// Which fields to extract: the built-in ones (from the server) plus your own
// custom fields; which are selected (their order is the column order); and
// which are required (records missing them are hidden from the results).
// Your choices are remembered between visits.

import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { usePersistentRef } from '../composables/usePersistentRef.js';
import { moveKey } from '../utils/records.js';

const isKeyList = (v) => Array.isArray(v) && v.every((k) => typeof k === 'string');
const isCustomList = (v) =>
  Array.isArray(v) && v.every((f) => f && typeof f.key === 'string' && typeof f.label === 'string' && Array.isArray(f.keywords));

const sameKeys = (a, b) => a.length === b.length && a.every((key) => b.includes(key));

/** "Matric Number" -> "custom_matric_number" (the server accepts custom_ + a-z, 0-9, _). */
function slug(label) {
  const s = label
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // drop the accents NFKD split off: "Número" -> "Numero"
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return s || 'field';
}

export const useFieldsStore = defineStore('fields', () => {
  // ── From the server
  const builtins = ref([]); // [{ key, label, group, type, description, aliases }]
  const groups = ref([]); // ['Identity', 'Contact', ...]
  const presets = ref([]); // [{ id, label, fields }]
  const limits = ref({ maxCustomFields: 30, maxPatternLength: 200 });

  // ── Your choices, remembered in localStorage
  const custom = usePersistentRef('fields.custom', [], { validate: isCustomList });
  const selected = usePersistentRef('fields.selected', null, { validate: isKeyList }); // null: never chosen
  const required = usePersistentRef('fields.required', [], { validate: isKeyList });

  // ── Derived state (computed values update themselves when what they read changes)
  const all = computed(() => [
    ...builtins.value,
    ...custom.value.map((f) => ({
      ...f,
      group: 'Custom',
      type: 'text',
      custom: true,
      description: f.description || `Your field. Labels: ${[f.label, ...f.keywords].join(', ')}.`,
    })),
  ]);
  const byKey = computed(() => new Map(all.value.map((f) => [f.key, f])));
  const selectedKeys = computed(() => selected.value ?? []);
  /** The selected fields, in column order. */
  const selectedFields = computed(() => selectedKeys.value.map((key) => byKey.value.get(key)).filter(Boolean));
  /** Fields by group, for the checkboxes. */
  const grouped = computed(() =>
    [...groups.value, 'Custom']
      .map((name) => ({ name, fields: all.value.filter((f) => f.group === name) }))
      .filter((g) => g.fields.length),
  );
  /** The selected keys in the order the fields are listed in (the Fields card), for "Reset order". */
  const listOrder = computed(() => all.value.map((f) => f.key).filter((key) => selectedKeys.value.includes(key)));
  const inListOrder = computed(() => listOrder.value.every((key, i) => key === selectedKeys.value[i]));
  /** The preset matching the selection exactly, if there is one. */
  const activePreset = computed(() => presets.value.find((p) => sameKeys(p.fields, selectedKeys.value))?.id ?? null);
  const canAddCustom = computed(() => custom.value.length < limits.value.maxCustomFields);
  /** Custom fields as the server expects them. */
  const customSpecs = computed(() =>
    custom.value.map(({ key, label, keywords, pattern, description }) => ({ key, label, keywords, pattern, description })),
  );

  // ── Actions
  function load(meta) {
    builtins.value = meta.fields;
    groups.value = meta.groups;
    presets.value = meta.presets;
    limits.value = meta.limits;
    if (selected.value === null) applyPreset(meta.defaultPreset);
    // Forget choices about fields that no longer exist.
    selected.value = selected.value.filter((key) => byKey.value.has(key));
    required.value = required.value.filter((key) => selected.value.includes(key));
  }

  const isSelected = (key) => selectedKeys.value.includes(key);
  const isRequired = (key) => required.value.includes(key);

  function toggle(key) {
    if (isSelected(key)) {
      selected.value = selected.value.filter((k) => k !== key);
      required.value = required.value.filter((k) => k !== key);
    } else {
      selected.value = [...selectedKeys.value, key]; // new fields go to the end (last column)
    }
  }

  function toggleRequired(key) {
    if (!isSelected(key)) return;
    required.value = isRequired(key) ? required.value.filter((k) => k !== key) : [...required.value, key];
  }

  // The column order is the order of `selected`. Changing it here moves the column
  // in the table, the "Columns:" chips and the exports, and it's remembered.

  /** Move a selected field to position `toIndex` (0 is the first column). */
  function moveField(key, toIndex) {
    if (selected.value === null) return; // nothing chosen yet: the default preset is still to come
    selected.value = moveKey(selected.value, key, toIndex);
  }

  /** Put the columns back in the order the fields are listed in. */
  function resetOrder() {
    if (selected.value !== null) selected.value = listOrder.value;
  }

  function applyPreset(id) {
    const preset = presets.value.find((p) => p.id === id);
    if (!preset) return;
    selected.value = [...preset.fields];
    required.value = required.value.filter((key) => preset.fields.includes(key));
  }

  function selectAll() {
    selected.value = [...new Set([...selectedKeys.value, ...all.value.map((f) => f.key)])];
  }

  function selectNone() {
    selected.value = [];
    required.value = [];
  }

  /**
   * Add a custom field, or update one when `key` is given.
   * @param {{ label: string, keywords: string[], pattern: string, description: string }} spec
   */
  function saveCustom(spec, key = null) {
    if (key) {
      custom.value = custom.value.map((f) => (f.key === key ? { ...f, ...spec } : f));
      return key;
    }
    let newKey = `custom_${slug(spec.label)}`;
    for (let n = 2; byKey.value.has(newKey); n += 1) newKey = `custom_${slug(spec.label)}_${n}`;
    custom.value = [...custom.value, { key: newKey, ...spec }];
    selected.value = [...selectedKeys.value, newKey]; // a new field is selected straight away
    return newKey;
  }

  function removeCustom(key) {
    custom.value = custom.value.filter((f) => f.key !== key);
    selected.value = selectedKeys.value.filter((k) => k !== key);
    required.value = required.value.filter((k) => k !== key);
  }

  return {
    builtins, groups, presets, limits, custom, selected, required,
    all, byKey, selectedKeys, selectedFields, grouped, listOrder, inListOrder, activePreset, canAddCustom, customSpecs,
    load, isSelected, isRequired, toggle, toggleRequired, moveField, resetOrder, applyPreset, selectAll, selectNone,
    saveCustom, removeCustom,
  };
});
