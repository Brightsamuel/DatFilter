<script setup>
// Page controls: Previous, Next, where you are, and how many rows per page.
// The parent binds both numbers with v-model, so this component can change them:
//   <TablePager v-model:page="..." v-model:page-size="..." :total="..." :sizes="..." />
import { computed, useId } from 'vue';

// defineModel gives a ref that reads the parent's value; writing to it asks the
// parent to change it (it emits "update:page" for you).
const page = defineModel('page', { type: Number, required: true });
const pageSize = defineModel('pageSize', { type: Number, required: true });

const { total, sizes } = defineProps({
  total: { type: Number, required: true }, // rows on all pages
  sizes: { type: Array, required: true }, // choices for rows per page
});

const id = useId();
const pageCount = computed(() => Math.max(1, Math.ceil(total / pageSize.value)));
</script>

<template>
  <!-- Nothing to page through when everything fits on the smallest page. -->
  <nav v-if="total > sizes[0]" class="pager" aria-label="Pages of results">
    <button type="button" class="button" :disabled="page <= 1" @click="page--">‹ Previous</button>
    <span class="pager__where">Page {{ page }} of {{ pageCount }}</span>
    <button type="button" class="button" :disabled="page >= pageCount" @click="page++">Next ›</button>
    <span class="pager__size">
      <label :for="`${id}-size`" class="muted small">Rows per page</label>
      <select :id="`${id}-size`" v-model="pageSize" class="select">
        <option v-for="size in sizes" :key="size" :value="size">{{ size }}</option>
      </select>
    </span>
  </nav>
</template>
