<script setup>
// Choose the fields to extract: presets, a checkbox per field, a ★ to make a
// field required, and your own custom fields.
import { computed, ref, useId } from 'vue';
import { useFieldsStore } from '../stores/fields.js';
import CustomFieldForm from './CustomFieldForm.vue';

const fields = useFieldsStore();
const id = useId();

/** null: no form open; 'new': adding a field; otherwise the key of the field being edited. */
const editing = ref(null);
const editingField = computed(() => (editing.value && editing.value !== 'new' ? fields.byKey.get(editing.value) : null));

function onSave(spec) {
  fields.saveCustom(spec, editingField.value?.key ?? null);
  editing.value = null;
}

/** "Full name, Email, Phone, Age": shown when hovering a preset. */
const presetFields = (preset) => preset.fields.map((key) => fields.byKey.get(key)?.label).filter(Boolean).join(', ');

function remove(field) {
  if (window.confirm(`Delete the custom field “${field.label}”?`)) fields.removeCustom(field.key);
}
</script>

<template>
  <div class="field-selector">
    <div class="row row--wrap">
      <div class="row row--wrap" role="group" aria-label="Presets">
        <button
          v-for="preset in fields.presets"
          :key="preset.id"
          type="button"
          class="button button--chip"
          :aria-pressed="fields.activePreset === preset.id"
          :title="presetFields(preset)"
          @click="fields.applyPreset(preset.id)"
        >
          {{ preset.label }}
        </button>
      </div>
      <div class="row row__push">
        <button type="button" class="button button--quiet" @click="fields.selectAll()">All</button>
        <button type="button" class="button button--quiet" @click="fields.selectNone()">None</button>
      </div>
    </div>

    <fieldset v-for="group in fields.grouped" :key="group.name" class="field-group">
      <legend class="field-group__legend">{{ group.name }}</legend>
      <div class="field-group__options">
        <div v-for="field in group.fields" :key="field.key" class="field-option" :class="{ 'field-option--on': fields.isSelected(field.key) }">
          <input
            :id="`${id}-${field.key}`"
            type="checkbox"
            class="checkbox"
            :checked="fields.isSelected(field.key)"
            :aria-describedby="`${id}-${field.key}-help`"
            @change="fields.toggle(field.key)"
          />
          <label :for="`${id}-${field.key}`" class="field-option__label" :title="field.description">{{ field.label }}</label>
          <span :id="`${id}-${field.key}-help`" class="visually-hidden">{{ field.description }}</span>

          <template v-if="field.custom">
            <button type="button" class="button button--icon" :aria-label="`Edit ${field.label}`" title="Edit" @click="editing = field.key">✎</button>
            <button type="button" class="button button--icon" :aria-label="`Delete ${field.label}`" title="Delete" @click="remove(field)">🗑</button>
          </template>

          <button
            type="button"
            class="star"
            :aria-pressed="fields.isRequired(field.key)"
            :aria-label="`Only show people with ${field.label}`"
            :title="fields.isSelected(field.key) ? 'Required: hide people without it' : 'Select the field first'"
            :disabled="!fields.isSelected(field.key)"
            @click="fields.toggleRequired(field.key)"
          >
            {{ fields.isRequired(field.key) ? '★' : '☆' }}
          </button>
        </div>
      </div>
    </fieldset>

    <CustomFieldForm
      v-if="editing"
      :key="editing"
      :field="editingField"
      :existing-fields="fields.all"
      :max-pattern-length="fields.limits.maxPatternLength"
      @save="onSave"
      @cancel="editing = null"
    />
    <button v-else type="button" class="button" :disabled="!fields.canAddCustom" @click="editing = 'new'">+ Add a custom field</button>

    <p class="summary">
      <template v-if="fields.selectedFields.length">
        <strong>Columns:</strong>
        <span v-for="field in fields.selectedFields" :key="field.key" class="chip" :class="{ 'chip--required': fields.isRequired(field.key) }">
          {{ field.label }}
          <template v-if="fields.isRequired(field.key)">
            <span aria-hidden="true">★</span><span class="visually-hidden">(required)</span>
          </template>
        </span>
      </template>
      <span v-else class="text-warning">No fields selected.</span>
    </p>
    <p class="help">★ makes a field required: people found without it are hidden from the results.</p>
    <p class="help">New fields go last. To change the order, drag a heading in the results table, or use Columns above it.</p>
  </div>
</template>
