import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  build: {
    outDir: 'dist',
    assetsDir: '', // flat output: the .exe embeds dist/* by file name
    license: true, // .vite/license.md: the bundled libraries' licenses, for the release zip (not embedded: it's in a subfolder)
    rollupOptions: {
      input: { index: 'index.html', editor: 'editor.html' },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
