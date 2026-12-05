<script setup>
// A button that opens a panel below it, for small tools such as "Columns".
// The content comes from the parent, which also gets a `close` function through
// a scoped slot, so a button inside the content can close the panel:
//   <DropdownPanel label="Columns">
//     <template #default="{ close }">
//       ...
//       <button @click="close()">Done</button>
//     </template>
//   </DropdownPanel>
// The panel closes on Esc, on a click outside it, and when focus moves out of it.
import { onWatcherCleanup, ref, useId, useTemplateRef, watch } from 'vue';

const { label, disabled = false } = defineProps({
  label: { type: String, required: true },
  disabled: Boolean,
});

const open = ref(false);
const panelId = `${useId()}-panel`;
const root = useTemplateRef('root');
const button = useTemplateRef('button');

/**
 * Close the panel. With refocus (Esc, a "Done" button) focus goes back to the
 * button: otherwise it would be lost when the panel and its content disappear.
 */
function close({ refocus = true } = {}) {
  if (!open.value) return;
  open.value = false;
  if (refocus) button.value?.focus();
}

// While the panel is open, a press anywhere else closes it. The listener exists
// only while it's open: onWatcherCleanup registers code that runs before the
// watcher runs again (when `open` changes) or when the component goes away.
watch(open, (isOpen) => {
  if (!isOpen) return;
  const onPointerDown = (event) => {
    if (!root.value?.contains(event.target)) close({ refocus: false });
  };
  document.addEventListener('pointerdown', onPointerDown);
  onWatcherCleanup(() => document.removeEventListener('pointerdown', onPointerDown));
});

/**
 * Focus moved to something outside the button and the panel (Tab or Shift+Tab).
 * relatedTarget is where focus went. It is null when focus went nowhere, for
 * example when a list item holding it was moved: the panel stays open then.
 */
function onFocusOut(event) {
  if (event.relatedTarget && !root.value.contains(event.relatedTarget)) close({ refocus: false });
}
</script>

<template>
  <div ref="root" class="dropdown" @keydown.esc="close()" @focusout="onFocusOut">
    <button
      ref="button"
      type="button"
      class="button dropdown__button"
      :aria-expanded="open"
      :aria-controls="open ? panelId : undefined"
      :disabled="disabled"
      @click="open = !open"
    >
      {{ label }}
      <span class="dropdown__caret" aria-hidden="true">▾</span>
    </button>

    <!-- tabindex="-1": a click on plain text inside the panel focuses the panel,
         so focus stays inside and Esc still reaches the keydown listener above. -->
    <div v-if="open" :id="panelId" class="dropdown__panel" role="group" :aria-label="label" tabindex="-1">
      <slot :close="close" />
    </div>
  </div>
</template>
