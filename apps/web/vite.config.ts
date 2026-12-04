import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  build: {
    outDir: 'dist',
    assetsDir: '', // flat output: the .exe embeds dist/* by file name
    rollupOptions: {
      input: { index: 'index.html', editor: 'editor.html' },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
