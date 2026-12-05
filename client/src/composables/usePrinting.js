// Printing the results. Print… in the Export menu calls print(); Ctrl+P (or the
// browser's own Print) skips our code, so the browser's beforeprint and
// afterprint events tell us about it instead.
//
// The print view (components/PrintView.vue) is only on the page while
// printing, so a long table isn't kept twice in the page the rest of the time.
// `printing` says when it should be there.
import { nextTick, onMounted, onUnmounted, ref } from 'vue';

export function usePrinting() {
  const printing = ref(false);

  async function print() {
    printing.value = true;
    // Vue doesn't change the page the moment a value changes: it gathers the
    // changes and applies them together a moment later. nextTick waits for that,
    // so the print view is on the page before the print dialog takes its picture.
    await nextTick();
    window.print();
  }

  // For Ctrl+P. Vue applies its changes as soon as this listener returns, which
  // is before the browser lays the page out for printing.
  const onBeforePrint = () => {
    printing.value = true;
  };
  const onAfterPrint = () => {
    printing.value = false;
  };

  // A composable can use lifecycle hooks: they belong to the component that
  // called it (App), so the listeners come and go with that component.
  onMounted(() => {
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
  });
  onUnmounted(() => {
    window.removeEventListener('beforeprint', onBeforePrint);
    window.removeEventListener('afterprint', onAfterPrint);
  });

  return { printing, print };
}
