<script setup>
// Add or edit a custom field. The form keeps its own draft and only tells the
// parent about it through events: "save" (with the new field) or "cancel".
import { computed, reactive, useId } from 'vue';

const props = defineProps({
  /** The field being edited, or null for a new one. */
  field: { type: Object, default: null },
  /** Every field that exists, to warn about labels that are already taken. */
  existingFields: { type: Array, default: () => [] },
  maxPatternLength: { type: Number, default: 200 },
});
const emit = defineEmits(['save', 'cancel']);
const id = useId();

// A copy of the field to edit: changes stay here until "Save".
const draft = reactive({
  label: props.field?.label ?? '',
  keywords: (props.field?.keywords ?? []).join(', '),
  pattern: props.field?.pattern ?? '',
  description: props.field?.description ?? '',
  sample: '', // text to try the pattern on
});

const keywordList = computed(() =>
  [...new Set(draft.keywords.split(',').map((k) => k.trim()).filter(Boolean))].slice(0, 20),
);

/** The pattern compiled the way the server will, or an error message. */
const compiled = computed(() => {
  const source = draft.pattern.trim();
  if (!source) return { re: null, error: '' };
  if (source.length > props.maxPatternLength) {
    return { re: null, error: `Keep the pattern under ${props.maxPatternLength} characters.` };
  }
  for (const flags of ['giu', 'gi']) {
    try {
      return { re: new RegExp(source, flags), error: '' };
    } catch (e) {
      if (flags === 'gi') return { re: null, error: e.message.replace(/^Invalid regular expression: /, '') };
    }
  }
  return { re: null, error: '' };
});

/** What the pattern finds in the sample text (the first group, if it has one). */
const sampleMatches = computed(() => {
  const { re } = compiled.value;
  if (!re || !draft.sample) return [];
  return [...draft.sample.matchAll(re)].map((m) => m[1] ?? m[0]).filter(Boolean).slice(0, 5);
});

const labelKey = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** A label another field already uses won't be found for this one: { word, owner } or null. */
const clash = computed(() => {
  const mine = [draft.label.trim(), ...keywordList.value].filter(Boolean);
  for (const f of props.existingFields) {
    if (f.key === props.field?.key) continue;
    const taken = new Set([f.label, ...(f.aliases ?? []), ...(f.keywords ?? [])].map(labelKey));
    const word = mine.find((w) => taken.has(labelKey(w)));
    if (word) return { word, owner: f.label };
  }
  return null;
});

const labelError = computed(() => {
  if (!draft.label.trim()) return 'Give the field a name.';
  if (draft.label.trim().length > 60) return 'Keep the name under 60 characters.';
  return '';
});
const canSave = computed(() => !labelError.value && !compiled.value.error);

function save() {
  if (!canSave.value) return;
  emit('save', {
    label: draft.label.trim().replace(/\s+/g, ' '),
    keywords: keywordList.value,
    pattern: draft.pattern.trim(),
    description: draft.description.trim(),
  });
}
</script>

<template>
  <form class="custom-form" novalidate @submit.prevent="save" @keydown.esc="emit('cancel')">
    <h3 class="custom-form__title">{{ field ? `Edit “${field.label}”` : 'New custom field' }}</h3>

    <div class="form-row">
      <label :for="`${id}-label`" class="label">Name</label>
      <input
        :id="`${id}-label`"
        v-model="draft.label"
        class="input"
        placeholder="e.g. Matric number"
        autocomplete="off"
        :aria-invalid="Boolean(labelError) && draft.label !== ''"
        :aria-describedby="`${id}-label-help`"
      />
      <p :id="`${id}-label-help`" class="help">
        It is also a label to look for: “Matric number: 2019/1234”.
        <span v-if="clash" class="text-warning">“{{ clash.word }}” already belongs to {{ clash.owner }}, so it won’t be found for this field.</span>
      </p>
    </div>

    <div class="form-row">
      <label :for="`${id}-keywords`" class="label">Other labels <span class="muted">(optional)</span></label>
      <input :id="`${id}-keywords`" v-model="draft.keywords" class="input" placeholder="e.g. matric no, reg number" autocomplete="off" />
      <p class="help">Separate them with commas. Column headers count too.</p>
    </div>

    <div class="form-row">
      <label :for="`${id}-pattern`" class="label">Pattern <span class="muted">(optional, for values without a label)</span></label>
      <input
        :id="`${id}-pattern`"
        v-model="draft.pattern"
        class="input input--mono"
        placeholder="e.g. \b\d{4}/\d{4,6}\b"
        autocomplete="off"
        spellcheck="false"
        :aria-invalid="Boolean(compiled.error)"
        :aria-describedby="`${id}-pattern-help`"
      />
      <p :id="`${id}-pattern-help`" class="help">
        <span v-if="compiled.error" class="text-error">That pattern doesn’t work: {{ compiled.error }}</span>
        <template v-else>A regular expression. With brackets ( ), only the first bracketed part is kept.</template>
      </p>
      <template v-if="compiled.re">
        <label :for="`${id}-sample`" class="label label--small">Try it on some text</label>
        <input :id="`${id}-sample`" v-model="draft.sample" class="input" placeholder="Reg: 2019/123456, room 4" autocomplete="off" />
        <p class="help" aria-live="polite">
          <template v-if="draft.sample && sampleMatches.length">
            Finds: <code v-for="(match, i) in sampleMatches" :key="i" class="chip chip--code">{{ match }}</code>
          </template>
          <template v-else-if="draft.sample">Finds nothing in this text.</template>
        </p>
      </template>
    </div>

    <div class="form-row">
      <label :for="`${id}-description`" class="label">Note <span class="muted">(optional)</span></label>
      <input :id="`${id}-description`" v-model="draft.description" class="input" placeholder="What this field is for" autocomplete="off" />
    </div>

    <div class="row row--end">
      <button type="button" class="button button--quiet" @click="emit('cancel')">Cancel</button>
      <button type="submit" class="button button--primary" :disabled="!canSave">{{ field ? 'Save changes' : 'Add field' }}</button>
    </div>
  </form>
</template>
