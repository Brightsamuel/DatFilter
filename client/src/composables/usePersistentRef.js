import { ref, watch } from 'vue';

// Bump the version when the shape of stored values changes, so old values are ignored.
const PREFIX = 'datfilter:v1:';

/**
 * A ref that remembers its value in localStorage between visits.
 *
 * It's a "composable": a function that uses Vue's reactivity (ref, watch...)
 * and can be called from any component or store.
 *
 * @template T
 * @param {string} key name to store it under
 * @param {T} initial the value when nothing (usable) is stored yet
 * @param {{ validate?: (value: unknown) => boolean }} [options] reject stored values of the wrong shape
 * @returns {import('vue').Ref<T>}
 */
export function usePersistentRef(key, initial, { validate } = {}) {
  const storageKey = PREFIX + key;
  const state = ref(load() ?? structuredClone(initial));

  // deep: also save when something inside an array or object changes
  watch(
    state,
    (value) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(value));
      } catch {
        // storage full or switched off (private browsing): keep working without saving
      }
    },
    { deep: true },
  );

  return state;

  function load() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw === null) return undefined;
      const value = JSON.parse(raw);
      return !validate || validate(value) ? value : undefined;
    } catch {
      return undefined; // unreadable: start fresh
    }
  }
}
