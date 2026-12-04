<script setup>
// A titled box. What goes inside comes from the parent through slots:
//   <AppCard title="Fields">            the default slot is the body
//     <template #actions>...</template> buttons in the header (optional)
//     ...
//   </AppCard>
import { useId } from 'vue';

defineProps({
  title: { type: String, required: true },
  step: { type: Number, default: null },
});

const headingId = useId(); // a unique id, so the section can name itself after its heading
</script>

<template>
  <section class="card" :aria-labelledby="headingId">
    <header class="card__header">
      <h2 :id="headingId" class="card__title">
        <span v-if="step" class="card__step" aria-hidden="true">{{ step }}</span>
        {{ title }}
      </h2>
      <div v-if="$slots.actions" class="card__actions">
        <slot name="actions" />
      </div>
    </header>
    <div class="card__body">
      <slot />
    </div>
  </section>
</template>
