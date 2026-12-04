import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    // During development the Vue app runs on Vite's server (5173) and the API on
    // Express (3001). The proxy forwards /api calls, so the browser sees one site.
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
});
