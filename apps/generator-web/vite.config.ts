import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: '/assets/studio/',
  build: {
    cssCodeSplit: false,
    emptyOutDir: true,
    outDir: path.join(projectRoot, 'dist'),
    rollupOptions: {
      input: path.join(projectRoot, 'src/client.tsx'),
      output: {
        assetFileNames: 'style[extname]',
        chunkFileNames: 'chunks/[name]-[hash].js',
        entryFileNames: 'app.js',
      },
    },
  },
  server: {
    port: 4311,
    proxy: {
      '/assets/monaco': 'http://127.0.0.1:4310',
      '/generation-studio': 'http://127.0.0.1:4310',
      '/v1': 'http://127.0.0.1:4310',
    },
  },
});
